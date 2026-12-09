import argparse
import hashlib
import json
import math
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression


ROOT = Path(__file__).resolve().parents[2]
POLICY = json.loads(
    (ROOT / "src/shared/churn/churn-policy.json").read_text(encoding="utf8")
)
TRAIN_START, TRAIN_END = POLICY["trainingStart"], POLICY["trainingEnd"]
VALIDATION_START, VALIDATION_END = POLICY["validationStart"], POLICY["validationEnd"]
UNKNOWN = "desconhecido"
CONSTRUCTION_LOSS_DAYS = 180
REGULAR_LOSS_DAYS = 90
NUMERIC_COLUMNS = (
    "diasDesdeUltimaCompra",
    "compras90Dias",
    "compras180Dias",
    "compras365Dias",
    "variacaoFaturamentoPct",
    "ticketMedioCentavos",
    "intervaloMedioDias",
    "percentualTitulosPagosComAtraso",
    "diasMediosAtraso",
    "valorVencidoCentavos",
)
CATEGORICAL_COLUMNS = ("segmento", "uf")


def splitDataset(dataset):
    cutoffs = pd.to_datetime(dataset["dataCorte"], format="%Y-%m-%d")
    if not cutoffs.dt.is_month_end.all():
        raise ValueError("The dataset must contain month-end cutoffs.")
    train = dataset.loc[cutoffs.between(TRAIN_START, TRAIN_END)]
    validation = dataset.loc[cutoffs.between(VALIDATION_START, VALIDATION_END)]
    return train, validation


def numericValue(value):
    if pd.isna(value) or (isinstance(value, str) and not value.strip()):
        return None
    number = float(value)
    if not math.isfinite(number):
        raise ValueError("Model inputs must be finite.")
    return number


def categoryValue(value):
    return UNKNOWN if pd.isna(value) or not str(value).strip() else str(value)


def fitPreprocessing(train, categoricalColumns=CATEGORICAL_COLUMNS):
    means = {}
    scales = {}
    for column in NUMERIC_COLUMNS:
        observed = [
            number
            for value in train[column]
            if (number := numericValue(value)) is not None
        ]
        if not observed:
            means[column], scales[column] = 0.0, 1.0
        elif min(observed) == max(observed):
            means[column], scales[column] = observed[0], 1.0
        else:
            means[column] = float(np.mean(observed))
            scales[column] = float(np.std(observed))

    categories = {
        column: sorted({categoryValue(value) for value in train[column]} | {UNKNOWN})
        for column in categoricalColumns
    }
    encodedCategories = [
        f"{column}={category}"
        for column, choices in categories.items()
        for category in choices
    ]
    return {
        "inputColumns": [*NUMERIC_COLUMNS, *categoricalColumns],
        "encodedColumns": [*NUMERIC_COLUMNS, *encodedCategories],
        "means": means,
        "scales": scales,
        "categories": categories,
    }


def encodeFeatures(row, preprocessing):
    vector = []
    for column in NUMERIC_COLUMNS:
        value = numericValue(row[column])
        mean = preprocessing["means"][column]
        filled = mean if value is None else value
        vector.append((filled - mean) / preprocessing["scales"][column])
    for column, choices in preprocessing["categories"].items():
        value = categoryValue(row[column])
        selected = value if value in choices else UNKNOWN
        vector.extend(float(category == selected) for category in choices)
    return vector


def modelProbability(row, model):
    vector = encodeFeatures(row, model)
    logit = float(np.dot(vector, model["coefficients"])) + model["intercept"]
    if logit >= 0:
        return 1 / (1 + math.exp(-logit))
    exp = math.exp(logit)
    return exp / (1 + exp)


def modelBand(probability, thresholds):
    if probability >= thresholds["high"]:
        return "ALTO"
    if probability >= thresholds["medium"]:
        return "MEDIO"
    return "BAIXO"


def segmentLossDays(segment):
    if str(segment).strip().lower().startswith("constru"):
        return CONSTRUCTION_LOSS_DAYS
    return REGULAR_LOSS_DAYS


def constructionRows(dataset):
    return (dataset["segmento"].map(segmentLossDays) == CONSTRUCTION_LOSS_DAYS).to_numpy(
        dtype=bool
    )


def evaluateValidation(validation, probabilities, highThreshold):
    positive = validation["rotulo"].to_numpy(dtype=int) == 1
    customers = validation["clienteId"].to_numpy()
    recency = validation["diasDesdeUltimaCompra"].to_numpy(dtype=int)
    lossDays = validation["segmento"].map(segmentLossDays).to_numpy(dtype=int)
    eligible = positive & (lossDays - recency >= 30)
    positiveRows = int(positive.sum())

    def summarize(flagged):
        flaggedRows = int(flagged.sum())
        truePositiveRows = int((positive & flagged).sum())
        return {
            "flaggedRows": flaggedRows,
            "truePositiveRows": truePositiveRows,
            "precision": truePositiveRows / flaggedRows if flaggedRows else None,
            "coverage": truePositiveRows / positiveRows if positiveRows else None,
            "earlyWarningCustomers": len(set(customers[eligible & flagged])),
        }

    return {
        "positiveCustomers": len(set(customers[positive])),
        "positiveRows": positiveRows,
        "model": summarize(np.asarray(probabilities) >= highThreshold),
        "baseline": summarize(validation["regraMaisDe60Dias"].to_numpy(dtype=int) == 1),
    }


def fScore(metrics, beta):
    precision = metrics["precision"] or 0
    coverage = metrics["coverage"] or 0
    denominator = beta**2 * precision + coverage
    return (1 + beta**2) * precision * coverage / denominator if denominator else 0


def chooseThresholds(validation, probabilities):
    boundaries = sorted({0.0, 1.0, *probabilities})
    midpoints = [(left + right) / 2 for left, right in zip(boundaries, boundaries[1:])]
    candidates = {
        threshold: evaluateValidation(validation, probabilities, threshold)["model"]
        for threshold in midpoints
    }

    def highRank(threshold):
        metrics = candidates[threshold]
        early = metrics["earlyWarningCustomers"]
        return early > 0, fScore(metrics, 1), early, threshold

    high = max(candidates, key=highRank)
    medium = max(
        (threshold for threshold in candidates if threshold < high),
        key=lambda threshold: (fScore(candidates[threshold], 2), threshold),
        default=high / 2,
    )
    return {"medium": medium, "high": high}


def topWeights(model):
    weights = zip(model["encodedColumns"], model["coefficients"], strict=True)
    return sorted(weights, key=lambda entry: abs(entry[1]), reverse=True)[:3]


def percentage(numerator, denominator):
    if not denominator:
        return "Unavailable"
    return f"{numerator}/{denominator} ({numerator / denominator:.1%})"


def renderReport(
    dataset, train, validation, probabilities, model, stateFreeModel,
    stateFreeProbabilities, incompleteOutcomes,
):
    thresholds = model["thresholds"]
    metrics = evaluateValidation(validation, probabilities, thresholds["high"])
    lowerBand = evaluateValidation(validation, probabilities, thresholds["medium"])["model"]
    excluded = dataset.drop(index=train.index.union(validation.index))
    excludedCutoffs = ", ".join(sorted(excluded["dataCorte"].unique())) or "None"
    bands = [modelBand(probability, thresholds) for probability in probabilities]
    weights = topWeights(model)
    stateWeights = sum(column.startswith("uf=") for column, _ in weights)
    construction = constructionRows(validation)
    constructionCustomers = dataset.loc[constructionRows(dataset), "clienteId"].nunique()
    constructionPositives = validation.loc[construction & (validation["rotulo"] == 1)]
    if construction.any():
        constructionLimitation = "Construction early-warning results depend on the positive customers counted above and are insufficient evidence of segment-level performance."
    else:
        constructionLimitation = "Construction has no validation rows with complete follow-up. Evaluating construction requires source coverage through the full 180-day horizon after a validation cutoff."
    lines = [
        "# Churn model validation (DATA-06)",
        "",
        f"Model `{model['version']}` was trained on {model['trainedAt']} with balanced logistic regression using the `liblinear` solver.",
        "",
        "<!-- prettier-ignore-start -->",
        "",
        "## Temporal split",
        "",
        "| Partition | Monthly cutoffs | Cutoffs | Rows | Positive labels | Incomplete outcomes excluded |",
        "| --- | --- | ---: | ---: | ---: | ---: |",
    ]
    for index, (name, window, rows) in enumerate((
        ("Training", f"{TRAIN_START} to {TRAIN_END}", train),
        ("Excluded", excludedCutoffs, excluded),
        ("Validation", f"{VALIDATION_START} to {VALIDATION_END}", validation),
    )):
        incomplete = "Unavailable" if incompleteOutcomes is None else incompleteOutcomes[index]
        lines.append(
            f"| {name} | {window} | {rows['dataCorte'].nunique()} | {len(rows)} | {int(rows['rotulo'].sum())} | {incomplete} |"
        )
    lines.extend([
        "",
        f"Training label observation ends by {POLICY['trainingCoverageEnd']} so no training outcome depends on data from the validation period. Preprocessing and model fitting use the training partition.",
        "",
        "| Cutoff | Rows | Positive labels |",
        "| --- | ---: | ---: |",
        *(
            f"| {cutoff} | {len(rows)} | {int(rows['rotulo'].sum())} |"
            for cutoff, rows in dataset.groupby("dataCorte")
        ),
        "",
        "## Early warning and high-risk performance",
        "",
        "An early warning counts a distinct customer once at a positive validation cutoff that precedes loss by at least 30 days. That includes day 60 for regular and unknown segments and day 150 for construction. S3T06 requires the strict more-than-60-day baseline, which can warn early for construction. Precision and coverage use validation rows.",
        "",
        "Both models use the same split and fitting and threshold selection procedures. The comparison model omits state and uses its own validation thresholds.",
        "",
        "| Cohort | Method | Customers warned at least 30 days early | Positive flagged rows | Precision | Coverage |",
        "| --- | --- | ---: | ---: | ---: | ---: |",
    ])
    for cohort, selection in (
        ("All", np.ones(len(validation), dtype=bool)),
        ("Regular and unknown", ~construction),
        ("Construtora", construction),
    ):
        rows = validation.loc[selection]
        comparison = evaluateValidation(rows, np.asarray(probabilities)[selection], thresholds["high"])
        withoutState = evaluateValidation(
            rows, np.asarray(stateFreeProbabilities)[selection],
            stateFreeModel["thresholds"]["high"],
        )["model"]
        for label, result in (
            ("Model at ALTO", comparison["model"]),
            ("`regraMaisDe60Dias`", comparison["baseline"]),
            ("Model without state at ALTO", withoutState),
        ):
            truePositives = result["truePositiveRows"]
            lines.append(
                f"| {cohort} | {label} | {result['earlyWarningCustomers']}/{comparison['positiveCustomers']} "
                f"| {truePositives} | {percentage(truePositives, result['flaggedRows'])} "
                f"| {percentage(truePositives, comparison['positiveRows'])} |"
            )
    lines.extend([
        "",
        f"The dataset includes {constructionCustomers} distinct construction customers. Construction validation has {int(construction.sum())} labelable rows and {len(constructionPositives)} positives. The distinct customer count among those positives is {constructionPositives['clienteId'].nunique()}.",
        "",
        "## Risk bands",
        "",
        "| Band | Validation rule | Rows |",
        "| --- | --- | ---: |",
        f"| ALTO | Probability at least {thresholds['high']} | {bands.count('ALTO')} |",
        f"| MEDIO | Probability at least {thresholds['medium']} and below the ALTO threshold | {bands.count('MEDIO')} |",
        f"| BAIXO | Probability below {thresholds['medium']} | {bands.count('BAIXO')} |",
        "",
        "Threshold candidates are midpoints between validation scores, with 0 and 1 as the outer boundaries. ALTO uses the best F1 among candidates with an early warning when available. Ties favor more early warnings, then the higher threshold. The lower threshold maximizes F2 for MEDIO plus ALTO to favor coverage, with ties favoring the higher threshold. When ALTO already uses the lowest candidate, the lower threshold is halfway from zero to ALTO.",
        "",
        f"Including MEDIO yields precision of {percentage(lowerBand['truePositiveRows'], lowerBand['flaggedRows'])} and coverage of {percentage(lowerBand['truePositiveRows'], metrics['positiveRows'])}.",
        "",
        "## Largest coefficients by absolute value",
        "",
        "| Encoded feature | Signed coefficient |",
        "| --- | ---: |",
        *(f"| `{column}` | {coefficient:+.6f} |" for column, coefficient in weights),
        "",
        "## Limitations",
        "",
        f"- Validation contains {metrics['positiveRows']} positive rows from {metrics['positiveCustomers']} distinct customers. Individual outcomes can materially change the aggregate metrics. The sample is too small to report reliable metrics by segment.",
        "- The same validation cutoffs select the thresholds and measure performance. These are validation estimates.",
        f"- The balanced model's probabilities are uncalibrated. Use them to rank risk and assign bands. Display the band instead of a percentage chance. In validation, {percentage(metrics['model']['truePositiveRows'], metrics['model']['flaggedRows'])} of ALTO rows had a positive outcome.",
        f"- State indicators account for {stateWeights} of the three largest coefficients by absolute value. The history has few customers per state, so these weights may be unstable in new data. State coefficients have no specific reason phrase.",
        "- Early cutoffs may have less than 365 days of history. Current registration attributes and current versions of old receivables can differ from historical values.",
        f"- The evaluation covers labeled cutoffs with a prior purchase and recency below the applicable segment loss limit. {constructionLimitation}",
        "",
        "## Why the model was not tuned further",
        "",
        f"Validation has {metrics['positiveCustomers']} distinct customers with a positive outcome. Selecting a variant from those results would be too sensitive to chance, and the card requires a clear gain to justify a different model. The published logistic regression stays simple and explainable. Retrain it manually when more history is available.",
        "",
        "<!-- prettier-ignore-end -->",
    ])
    return "\n".join(lines) + "\n"


def fitModel(train, validation, categoricalColumns=CATEGORICAL_COLUMNS):
    preprocessing = fitPreprocessing(train, categoricalColumns)
    trainMatrix = [encodeFeatures(row, preprocessing) for row in train.to_dict("records")]
    estimator = LogisticRegression(
        class_weight="balanced", solver="liblinear", max_iter=1000, random_state=0
    )
    estimator.fit(trainMatrix, train["rotulo"].to_numpy(dtype=int))
    model = {
        "trainedAt": datetime.now(ZoneInfo("America/Recife")).date().isoformat(),
        **preprocessing,
        "coefficients": estimator.coef_[0].tolist(),
        "intercept": float(estimator.intercept_[0]),
    }
    probabilities = [modelProbability(row, model) for row in validation.to_dict("records")]
    model["thresholds"] = chooseThresholds(validation, probabilities)
    return model, probabilities


def validateExportPaths(csvPath, modelPath, reportPath):
    if modelPath.is_symlink() or reportPath.is_symlink():
        raise ValueError("The output paths must not be symbolic links.")
    inputFile = csvPath.resolve(strict=True)
    modelFile, reportFile = modelPath.resolve(), reportPath.resolve()
    if not inputFile.is_file():
        raise ValueError("The training input must be a regular file.")
    for output in (modelFile, reportFile):
        if (output.exists() and not output.is_file()) or any(
            parent.exists() and not parent.is_dir() for parent in output.parents
        ):
            raise ValueError("The output paths must be regular files.")
    paths = (inputFile, modelFile, reportFile)
    for index, first in enumerate(paths):
        for second in paths[index + 1:]:
            if (
                first == second
                or first in second.parents
                or second in first.parents
                or (first.exists() and second.exists() and first.samefile(second))
            ):
                raise ValueError("The training input and outputs must be distinct files.")
    if modelFile.exists():
        previousModel = json.loads(modelFile.read_text(encoding="utf8"))
        if (
            not isinstance(previousModel, dict)
            or not str(previousModel.get("version", "")).startswith("churn-logreg-")
        ):
            raise ValueError("The existing model output is not a churn model.")
    if reportFile.exists():
        with reportFile.open(encoding="utf8") as existingReport:
            if existingReport.readline().strip() != "# Churn model validation (DATA-06)":
                raise ValueError("The existing report output is not a churn report.")
    return inputFile, modelFile, reportFile


def readDataset(csvInput):
    return pd.read_csv(
        csvInput,
        dtype={column: "string" for column in ("clienteId", "dataCorte", *CATEGORICAL_COLUMNS)},
        keep_default_na=False,
    )


def trainDataset(dataset, incompleteOutcomes=None):
    train, validation = splitDataset(dataset)
    if train.empty or validation.empty:
        raise ValueError("The fixed split requires both training and validation rows.")
    model, probabilities = fitModel(train, validation)
    canonicalModel = json.dumps(model, sort_keys=True, allow_nan=False).encode()
    fingerprint = hashlib.sha256(canonicalModel).hexdigest()[:12]
    model["version"] = f"churn-logreg-{model['trainedAt']}-{fingerprint}"

    stateFreeModel, stateFreeProbabilities = fitModel(train, validation, ("segmento",))
    report = renderReport(
        dataset, train, validation, probabilities, model, stateFreeModel,
        stateFreeProbabilities, incompleteOutcomes,
    )
    return model, report


def trainModel(csvPath, modelPath, reportPath, incompleteOutcomes=None):
    csvPath, modelPath, reportPath = validateExportPaths(csvPath, modelPath, reportPath)
    model, report = trainDataset(readDataset(csvPath), incompleteOutcomes)
    serialized = json.dumps(model, ensure_ascii=False, indent=2, allow_nan=False)
    modelPath.parent.mkdir(parents=True, exist_ok=True)
    reportPath.parent.mkdir(parents=True, exist_ok=True)
    with (
        TemporaryDirectory(dir=modelPath.parent) as modelFolder,
        TemporaryDirectory(dir=reportPath.parent) as reportFolder,
    ):
        modelDraft = Path(modelFolder) / modelPath.name
        reportDraft = Path(reportFolder) / reportPath.name
        modelDraft.write_text(serialized + "\n", encoding="utf8")
        reportDraft.write_text(report, encoding="utf8")
        reportDraft.replace(reportPath)
        modelDraft.replace(modelPath)
    return model


def main():
    parser = argparse.ArgumentParser(description="Train and validate the DATA-06 churn model.")
    parser.add_argument("--input", type=Path, default=ROOT / "data/churn-dataset/churn-dataset.csv")
    parser.add_argument("--model", type=Path, default=ROOT / "src/shared/churn/churn-model.json")
    parser.add_argument("--report", type=Path, default=ROOT / "docs/data/churn-modelo.md")
    parser.add_argument(
        "--incomplete-outcomes", type=int, nargs=3,
        metavar=("TRAINING", "EXCLUDED", "VALIDATION"),
        help="Aggregate counts printed by the dataset export.",
    )
    args = parser.parse_args()
    if args.incomplete_outcomes and min(args.incomplete_outcomes) < 0:
        parser.error("Incomplete outcome counts must be nonnegative.")
    try:
        trainModel(args.input, args.model, args.report, args.incomplete_outcomes)
    except (OSError, ValueError, KeyError, TypeError):
        parser.exit(1, "Training failed. Check the private dataset, fixed split, and output paths.\n")
    print("Churn model and aggregate validation report exported.")


if __name__ == "__main__":
    main()
