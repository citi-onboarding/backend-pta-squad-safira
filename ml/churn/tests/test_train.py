import json
import math
from datetime import date, datetime, timedelta
from importlib import import_module
from pathlib import Path

import pandas as pd
import pytest


def loadTrainer():
    trainer = Path(__file__).resolve().parents[1] / "train.py"
    assert trainer.is_file(), "DATA-06 trainer is missing: ml/churn/train.py"
    return import_module("ml.churn.train")


def test_segment_loss_days_match_shared_examples():
    trainer = loadTrainer()
    examplesPath = trainer.ROOT / "src/shared/churn/segment-loss-days.examples.json"
    examples = json.loads(examplesPath.read_text(encoding="utf-8"))
    segmentLossDays = getattr(trainer, "segmentLossDays", None)

    assert callable(segmentLossDays), "train.py must expose segmentLossDays"
    assert {segment: segmentLossDays(segment) for segment in examples} == examples


def datasetRow(cutoff, customer="synthetic-training-customer", **changes):
    return {
        "clienteId": customer,
        "dataCorte": cutoff,
        "diasDesdeUltimaCompra": 18,
        "compras90Dias": 3,
        "compras180Dias": 6,
        "compras365Dias": 10,
        "variacaoFaturamentoPct": 0,
        "ticketMedioCentavos": 11000,
        "intervaloMedioDias": 24,
        "percentualTitulosPagosComAtraso": 0,
        "diasMediosAtraso": None,
        "valorVencidoCentavos": 0,
        "segmento": "Synthetic segment",
        "uf": "PE",
        "regraMaisDe60Dias": 0,
        "rotulo": 0,
        **changes,
    }


@pytest.fixture
def dataset():
    return pd.DataFrame(
        [
            datasetRow("2025-06-30"),
            datasetRow("2025-07-31"),
            datasetRow("2026-02-28", variacaoFaturamentoPct=20),
            datasetRow(
                "2026-03-31",
                diasDesdeUltimaCompra=59,
                variacaoFaturamentoPct="  ",
                rotulo=1,
            ),
            datasetRow("2026-04-30"),
            datasetRow("2026-05-31"),
            datasetRow(
                "2026-06-30",
                "synthetic-validation-customer",
                variacaoFaturamentoPct=5000,
                segmento="Unseen synthetic segment",
                uf="PB",
            ),
            datasetRow("2026-07-31", diasDesdeUltimaCompra=70, rotulo=1),
            datasetRow("2026-08-31", diasDesdeUltimaCompra=55, rotulo=1),
            datasetRow("2026-09-30"),
        ]
    )


def test_temporal_split_purges_april_and_may_and_separates_label_windows(dataset):
    train, validation = loadTrainer().splitDataset(dataset)

    assert train["dataCorte"].tolist() == ["2025-07-31", "2026-02-28", "2026-03-31"]
    assert validation["dataCorte"].tolist() == ["2026-06-30", "2026-07-31", "2026-08-31"]
    finalTrainingHorizon = date.fromisoformat(
        train["dataCorte"].max()
    ) + timedelta(days=90)
    assert finalTrainingHorizon == date(2026, 6, 29)
    assert finalTrainingHorizon < date.fromisoformat(validation["dataCorte"].min())


def test_preprocessing_is_fitted_on_training_without_non_predictors(dataset):
    trainer = loadTrainer()
    train, _ = trainer.splitDataset(dataset)
    preprocessing = trainer.fitPreprocessing(train)

    assert set(preprocessing["inputColumns"]).isdisjoint(
        {"clienteId", "dataCorte", "regraMaisDe60Dias", "rotulo"}
    )
    assert preprocessing["means"]["variacaoFaturamentoPct"] == pytest.approx(10)
    assert preprocessing["scales"]["variacaoFaturamentoPct"] == pytest.approx(10)
    assert preprocessing["means"]["diasMediosAtraso"] == 0
    assert preprocessing["scales"]["diasMediosAtraso"] == 1
    assert set(preprocessing["categories"]["segmento"]) == {
        "Synthetic segment",
        "desconhecido",
    }
    assert set(preprocessing["categories"]["uf"]) == {"PE", "desconhecido"}


def test_encoding_imputes_blanks_but_preserves_observed_zero(dataset):
    trainer = loadTrainer()
    train, _ = trainer.splitDataset(dataset)
    preprocessing = trainer.fitPreprocessing(train)
    zero = datasetRow("2026-06-30", variacaoFaturamentoPct=0, segmento="")
    missing = datasetRow(
        "2026-06-30", variacaoFaturamentoPct="  ", segmento="Unseen segment"
    )
    zeroEncoded = trainer.encodeFeatures(zero, preprocessing)
    missingEncoded = trainer.encodeFeatures(missing, preprocessing)
    columnIndex = preprocessing["encodedColumns"].index("variacaoFaturamentoPct")

    assert zeroEncoded[columnIndex] == pytest.approx(-1)
    assert missingEncoded[columnIndex] == pytest.approx(0)
    unknownIndex = preprocessing["encodedColumns"].index("segmento=desconhecido")
    assert zeroEncoded[unknownIndex] == missingEncoded[unknownIndex] == 1


def testComparisonWithoutStateFitsScoresWithoutUf(dataset):
    trainer = loadTrainer()
    train, validation = trainer.splitDataset(dataset)
    published, _ = trainer.fitModel(train, validation)
    comparison, probabilities = trainer.fitModel(train, validation, ("segmento",))

    assert "uf" in published["inputColumns"]
    assert "uf" not in comparison["inputColumns"]
    assert not any(column.startswith("uf=") for column in comparison["encodedColumns"])
    assert set(comparison["categories"]) == {"segmento"}
    assert 0 <= comparison["thresholds"]["medium"] < comparison["thresholds"]["high"] <= 1
    example = validation.iloc[0].to_dict()
    example.pop("uf")
    assert trainer.modelProbability(example, comparison) == pytest.approx(probabilities[0])


@pytest.mark.parametrize(
    "destination", ["input-link", "shared-output", "invalid-parent", "unrelated-file"]
)
def testRejectsUnsafeExportDestinationsBeforeWriting(dataset, tmp_path, destination):
    trainer = loadTrainer()
    csv = tmp_path / "churn-dataset.csv"
    dataset.to_csv(csv, index=False)
    before = csv.read_bytes()
    model = tmp_path / "model.json"
    if destination == "input-link":
        report = tmp_path / "report.md"
        report.symlink_to(csv)
    elif destination == "shared-output":
        report = model
    elif destination == "unrelated-file":
        report = tmp_path / "README.md"
        report.write_text("# Existing documentation\n", encoding="utf8")
    else:
        report = csv / "report.md"

    with pytest.raises(ValueError):
        trainer.trainModel(csv, model, report)

    assert csv.read_bytes() == before
    assert not model.exists()
    if destination == "unrelated-file":
        assert report.read_text(encoding="utf8") == "# Existing documentation\n"


def test_json_export_contains_reproducible_parameters_without_customer_rows(
    dataset, tmp_path
):
    trainer = loadTrainer()
    csv = tmp_path / "churn-dataset.csv"
    modelPath = tmp_path / "churn-model.json"
    reportPath = tmp_path / "churn-modelo.md"
    dataset.to_csv(csv, index=False)

    trainer.trainModel(csv, modelPath, reportPath, (1, 2, 3))

    rawModel = modelPath.read_text(encoding="utf8")
    model = json.loads(rawModel)
    assert {
        "version",
        "trainedAt",
        "inputColumns",
        "encodedColumns",
        "means",
        "scales",
        "categories",
        "coefficients",
        "intercept",
        "thresholds",
    } <= model.keys()
    assert model["version"]
    assert datetime.fromisoformat(model["trainedAt"])
    assert set(model["means"]) == set(model["scales"])
    assert all(
        math.isfinite(scale) and scale > 0 for scale in model["scales"].values()
    )
    assert model["means"]["variacaoFaturamentoPct"] == pytest.approx(10)
    assert model["scales"]["variacaoFaturamentoPct"] == pytest.approx(10)
    assert set(model["categories"]) == {"segmento", "uf"}
    assert set(model["categories"]["uf"]) == {"PE", "desconhecido"}
    assert len(model["encodedColumns"]) == len(model["coefficients"])
    assert all(
        math.isfinite(value) for value in [*model["coefficients"], model["intercept"]]
    )
    assert 0 <= model["thresholds"]["medium"] < model["thresholds"]["high"] <= 1
    assert reportPath.is_file()
    report = reportPath.read_text(encoding="utf8")
    assert "| Training | 2025-07-31 to 2026-03-31 | 3 | 3 | 1 | 1 |" in report
    assert "| Validation | 2026-06-30 to 2026-08-31 | 3 | 3 | 2 | 3 |" in report
    assert "clienteId" not in rawModel
    for customer in dataset["clienteId"].unique():
        assert customer not in rawModel


@pytest.mark.parametrize(
    ("segment", "expectedLimitation"),
    [
        ("Varejo", "Construction has no validation rows with complete follow-up."),
        ("Construtora Civil", "Construction early-warning results depend on the positive customers counted above"),
    ],
)
def test_report_describes_construction_validation_coverage(
    dataset, segment, expectedLimitation
):
    trainer = loadTrainer()
    dataset.loc[dataset["dataCorte"] == "2026-07-31", "segmento"] = segment

    _, report = trainer.trainDataset(dataset)

    limitations = report.split("## Limitations\n", 1)[1].split("\n## ", 1)[0]
    assert expectedLimitation in limitations


@pytest.fixture
def validation():
    rows = [
        ("2026-06-30", "synthetic-early", 29, 1),
        ("2026-07-31", "synthetic-early", 60, 1),
        ("2026-07-31", "synthetic-late", 61, 1),
        ("2026-08-31", "synthetic-missed", 20, 1),
        ("2026-08-31", "synthetic-false-positive", 60, 0),
        ("2026-08-31", "synthetic-baseline-false-positive", 61, 0),
    ]
    return pd.DataFrame(
        [
            datasetRow(
                cutoff,
                customer,
                diasDesdeUltimaCompra=recency,
                regraMaisDe60Dias=int(recency > 60),
                rotulo=label,
            )
            for cutoff, customer, recency, label in rows
        ]
    )


def test_early_warnings_include_day_60_once_and_exclude_day_61(validation):
    evaluateValidation = loadTrainer().evaluateValidation
    metrics = evaluateValidation(validation, [0.9, 0.9, 0.9, 0.2, 0.8, 0.2], 0.8)
    boundaryOnly = evaluateValidation(
        validation, [0.2, 0.9, 0.9, 0.2, 0.8, 0.2], 0.8
    )

    assert metrics["positiveCustomers"] == 3
    assert metrics["model"]["earlyWarningCustomers"] == 1
    assert metrics["baseline"]["earlyWarningCustomers"] == 0
    assert boundaryOnly["model"]["earlyWarningCustomers"] == 1


@pytest.mark.parametrize(
    ("segment", "recency", "modelWarnings", "baselineWarnings"),
    [
        ("Synthetic retail", 60, 1, 0),
        ("Synthetic retail", 61, 0, 0),
        ("desconhecido", 60, 1, 0),
        ("desconhecido", 61, 0, 0),
        ("  cOnStRuToRa  ", 150, 1, 1),
        ("Construtora", 151, 0, 0),
    ],
)
def test_early_warning_uses_segment_recency_for_both_methods(
    segment, recency, modelWarnings, baselineWarnings
):
    validation = pd.DataFrame(
        [
            datasetRow(
                "2026-08-31",
                segmento=segment,
                diasDesdeUltimaCompra=recency,
                regraMaisDe60Dias=int(recency > 60),
                rotulo=1,
            )
        ]
    )

    metrics = loadTrainer().evaluateValidation(validation, [0.9], 0.8)

    assert (
        metrics["model"]["earlyWarningCustomers"],
        metrics["baseline"]["earlyWarningCustomers"],
    ) == (modelWarnings, baselineWarnings)


def test_high_band_precision_and_coverage_use_validation_rows(validation):
    metrics = loadTrainer().evaluateValidation(
        validation, [0.9, 0.9, 0.9, 0.2, 0.8, 0.2], 0.8
    )

    assert metrics["positiveRows"] == 4
    assert metrics["model"]["flaggedRows"] == 4
    assert metrics["model"]["truePositiveRows"] == 3
    assert metrics["model"]["precision"] == pytest.approx(3 / 4)
    assert metrics["model"]["coverage"] == pytest.approx(3 / 4)
    assert metrics["baseline"]["flaggedRows"] == 2
    assert metrics["baseline"]["truePositiveRows"] == 1
    assert metrics["baseline"]["precision"] == pytest.approx(1 / 2)
    assert metrics["baseline"]["coverage"] == pytest.approx(1 / 4)


def test_metrics_with_empty_denominators_are_unavailable():
    negative = pd.DataFrame([datasetRow("2026-08-31")])
    metrics = loadTrainer().evaluateValidation(negative, [0.1], 0.8)

    assert metrics["model"]["precision"] is None
    assert metrics["model"]["coverage"] is None
