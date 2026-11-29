# Smart Flood Monitor ML Service

An independently runnable Flask service with a Random Forest risk classifier and an LSTM next-period rainfall model. Both models are trained from CSV data in this directory; the service has no database or external service connection.

## Important data note

`data/training_data.csv` is a small, clearly labelled synthetic SAMPLE/DEMO dataset created only to exercise the training pipeline. It is **not observed Nairobi weather data**, and the resulting models are demonstrations rather than production-ready or scientifically validated models. Replace it with verified historical rainfall/weather data from approved project sources before drawing operational conclusions.

## Setup and train

From `ml-service/`, create/activate a Python virtual environment, then run:

```sh
python -m pip install -r requirements.txt
python -m src.train_random_forest
python -m src.train_lstm
python app.py
```

The LSTM uses a 12-observation window by default. Configure it with `python -m src.train_lstm --window 12 --epochs 30`; its trained window and normalization scaler are saved alongside the model. For a different CSV, pass `--csv path/to/file.csv` to either trainer. The CSV must include `rainfall_mm`, the six classifier features, `area`, and `risk_level`.

Training writes `models/random_forest.joblib` and `models/lstm_model.keras`, plus the LSTM scaler and window metadata. The model artifacts are generated locally and are not committed as pre-trained/validated models.

## API

- `GET /health` reports service status.
- `POST /predict/risk` expects JSON fields `rainfall_mm`, `rainfall_duration_hours`, `rainfall_6h_mm`, `rainfall_12h_mm`, `rainfall_intensity_mm_per_hour`, `rainfall_change_mm`, and `area`. It returns `riskLevel`, class `probabilities`, `model`, and `dataMode`.
- `POST /predict/rainfall` expects `{"sequence": [ ... ]}` with at least the model's configured number of prior rainfall observations in millimetres. It returns `predictedRainfallMm`, `model`, and `dataMode`.

Prediction endpoints return `503` with a useful message until their model artifacts have been trained. Responses use `dataMode: "demo"` for this sample-data setup.

## Random Forest V2

The V2 risk endpoint uses a trained Random Forest classifier and a feature configuration saved in `models/`. It accepts the following rainfall features in millimetres, except rainfall intensity (mm/hour) and duration (hours):

* `daily_rainfall_mm`
* `rainfall_previous_day_mm`
* `rainfall_two_days_before_mm`
* `rainfall_3day_total_mm`
* `rainfall_5day_total_mm`
* `rainfall_7day_total_mm`
* `max_rainfall_6h_mm`
* `max_rainfall_12h_mm`
* `max_rainfall_intensity_mm_per_hour`
* `max_rainfall_duration_hours`

Use `POST /predict/risk-v2` with a JSON object containing all ten features. The response includes the predicted class, estimated flood probability, risk level, and features used.

**Research limitation:** The V2 model was evaluated on a time-based test set and failed to identify the two flood-labelled test observations. It is experimental and must not be treated as a validated flood-warning system. Report its limitations honestly and validate it with additional verified flood and rainfall records before operational use.

For a lightweight API deployment, `requirements-api.txt` lists the dependencies needed for the Random Forest endpoint. The full `requirements.txt` remains available for training and the LSTM rainfall endpoint.

## V3 prediction and alert behaviour

The V3 service loads `models/random_forest_flood_model.pkl`, predicts one of the saved classes (`Low`, `Moderate`, `High`, `Critical`), and returns the class probabilities. The prediction is the classifier's selected class; the saved probability is its model score for that class. Neither value is a calibrated real-world probability unless calibration has been separately evaluated.

The model bundle also stores three area-specific discharge reference values, returned by the API as `dischargeThresholds`. The application displays these as reference values. They are used in the bundle's model-labelling context; the Node.js notification route does not compare the latest discharge directly against them. Do not describe any of them as an independent, operational alert cutoff.

The Node.js application creates an alert record only when the predicted class is `High` or `Critical`. A matching alert for the same area and class within six hours is deduplicated. SMS is attempted only for active, opted-in subscribers who selected that area. Lower classes are saved as predictions but do not create alert records or send SMS.

The Node.js backend runs an automatic assessment cycle for all four areas at startup and every 60 minutes by default (`AUTO_MONITOR_INTERVAL_MS` can set a longer interval; the minimum is 15 minutes). It fetches the latest available weather-model estimates and GloFAS discharge data, skips inputs with missing values or stale timestamps, then sends each complete input set to the V3 model. This removes the need to submit the prediction form for routine assessments. The dashboard refreshes its display automatically every 15 minutes while open. The worker needs `ML_SERVICE_URL` configured and the V3 model service available; cycle status is included in `/api/dashboard`. High/Critical automated results use the same opted-in SMS rules as manual predictions.

This is automatic polling of model products, not real-time telemetry. Open-Meteo notes that forecast model refresh cadence depends on the selected upstream model (often hourly to every six hours), while GloFAS discharge products are daily at about 5 km resolution. The area-centre coordinates and shared 0.6 runoff coefficient are still approximations. Before presenting this as production flood warning, replace these assumptions with verified site-specific sensor or gauge feeds, documented catchment parameters and operationally validated thresholds, and evaluate alert false-positive/false-negative rates. Keep an operations owner responsible for failed-cycle monitoring and alert escalation.

For a defensible project demonstration, describe this as a prototype inference-and-notification pipeline. The current V3 artifact's full training recipe and evaluation report are not included here, and the model's locally stored thresholds are not validated flood-warning levels. A production warning rule needs verified Nairobi rainfall and river-gauge/flood-impact records, documented threshold derivation per catchment, temporal holdout evaluation (including missed-event and false-alarm rates), and review with Kenya Meteorological Department / water and emergency-management partners. Kenya Meteorological Department advisories sometimes describe heavy rainfall as more than 20 mm in 24 hours for specified areas and periods; that is a rainfall advisory example, not a universal Nairobi flood trigger. WMO guidance likewise says triggers should be tied to local conditions and impacts rather than chosen arbitrarily.
