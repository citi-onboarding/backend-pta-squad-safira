# Churn model training (DATA-06)

Use Python 3.12 for offline training. The backend scores with the versioned JSON artifact.

## Local environment

Run from the backend repository root.

```bash
python3.12 -m venv ml/churn/.venv
ml/churn/.venv/bin/python -m pip install -r ml/churn/requirements.txt
```

## Generate the dataset and train

Prepare a disposable PostgreSQL database with the historical load and a successful full ERP receivable sync. Follow the [DATA-05 recovery guide](../../docs/data/churn-variaveis.md#restore-coverage-in-a-disposable-database). Set up a local, Git-ignored `.env.s3t06` for that database and clear any inherited `DATABASE_URL` in the shell running the export.

```bash
(
  unset DATABASE_URL
  DOTENV_CONFIG_PATH=.env.s3t06 pnpm data:churn-dataset -- --output "data/churn-dataset"
)
ml/churn/.venv/bin/python ml/churn/train.py --incomplete-outcomes TRAINING EXCLUDED VALIDATION
ml/churn/.venv/bin/python -m pytest ml/churn/tests -v
```

Replace `TRAINING EXCLUDED VALIDATION` with the three counts printed by the export in that order. Keep the source spreadsheets outside the repository. The export writes the private CSV to the Git-ignored `data/churn-dataset/` directory, which the Docker context also excludes. Keep the spreadsheets, CSV, disposable database contents, and credentials out of Git, PRs, fixtures, and logs. Run the tests on synthetic fixtures.

## Retrain manually

When more history is available, regenerate the dataset and run `train.py` again. Review the aggregate [validation report](../../docs/data/churn-modelo.md), refresh the three synthetic Python-to-TypeScript parity expectations from the new model, and run the Python and TypeScript checks. Open a PR with the new [model JSON](../../src/shared/churn/churn-model.json), the aggregate report, and the updated parity expectations. The scheduled job uses the model shipped in the application.
