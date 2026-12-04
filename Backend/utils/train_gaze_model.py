from __future__ import annotations

import numpy as np
import pandas as pd
import joblib
from pathlib import Path

from sklearn.model_selection import train_test_split
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    accuracy_score,
    roc_auc_score,
    precision_score,
    recall_score,
    f1_score
)
from sklearn.preprocessing import StandardScaler

import xgboost as xgb


# ================= CONFIG =================
DATA_PATH = Path("gaze_dataset.csv")
MODEL_PATH = Path("gaze_xgb2.pkl")

FEATURES = [
    "iris_x",
    "iris_y",
    "gaze_mag",
    "gaze_direction",
    "pitch",
    "yaw"
]

LABEL = "label"


# ================= PREPROCESS =================
def preprocess(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()

    # 🔥 amplify eye signal
    df["iris_x"] *= 50
    df["iris_y"] *= 50

    # 🔥 reduce head dominance
    df["yaw"] /= 10
    df["pitch"] /= 10

    # 🔥 gaze features
    df["gaze_mag"] = np.sqrt(df["iris_x"]**2 + df["iris_y"]**2)
    df["gaze_direction"] = df["iris_x"] / (np.abs(df["iris_y"]) + 1e-5)

    # clip extreme values
    df["yaw"] = df["yaw"].clip(-5, 5)
    df["pitch"] = df["pitch"].clip(-5, 5)

    return df


# ================= LOAD =================
def load_data():
    df = pd.read_csv(DATA_PATH)

    df = df.dropna()
    df[LABEL] = df[LABEL].astype(int)

    df = preprocess(df)

    X = df[FEATURES]
    y = df[LABEL]

    return X, y


# ================= TRAIN =================
def train():
    X, y = load_data()

    # split
    X_train, X_temp, y_train, y_temp = train_test_split(
        X, y, test_size=0.3, stratify=y, random_state=42
    )

    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.5, stratify=y_temp, random_state=42
    )

    # scale features
    scaler = StandardScaler()
    X_train = scaler.fit_transform(X_train)
    X_val = scaler.transform(X_val)
    X_test = scaler.transform(X_test)

    # convert to DMatrix
    dtrain = xgb.DMatrix(X_train, label=y_train)
    dval = xgb.DMatrix(X_val, label=y_val)
    dtest = xgb.DMatrix(X_test, label=y_test)

    # params
    params = {
        "objective": "binary:logistic",
        "eval_metric": ["logloss", "auc"],
        "max_depth": 6,
        "eta": 0.05,
        "subsample": 0.8,
        "colsample_bytree": 0.8,
        "seed": 42
    }

    evals = [(dtrain, "train"), (dval, "val")]

    print("\n🚀 Training started...\n")

    model = xgb.train(
        params,
        dtrain,
        num_boost_round=1000,              # like epochs
        evals=evals,
        early_stopping_rounds=50,          # stops when no improvement
        verbose_eval=50
    )

    print("\n✅ Training finished\n")

    # ================= EVALUATION =================
    preds_prob = model.predict(dtest)
    preds = (preds_prob > 0.5).astype(int)

    print("🔹 Accuracy:", accuracy_score(y_test, preds))
    print("🔹 Precision:", precision_score(y_test, preds))
    print("🔹 Recall:", recall_score(y_test, preds))
    print("🔹 F1 Score:", f1_score(y_test, preds))
    print("🔹 ROC-AUC:", roc_auc_score(y_test, preds_prob))

    print("\n📊 Classification Report:\n")
    print(classification_report(y_test, preds))

    print("\n📊 Confusion Matrix:\n")
    print(confusion_matrix(y_test, preds))

    # ================= FEATURE IMPORTANCE =================
    print("\n🔥 Feature Importance:\n")
    scores = model.get_score(importance_type="weight")

    for f in FEATURES:
        print(f"{f}: {scores.get(f, 0)}")

    # ================= SAVE =================
    joblib.dump(
        {
            "model": model,
            "scaler": scaler,
            "features": FEATURES
        },
        MODEL_PATH
    )

    print(f"\n💾 Model saved → {MODEL_PATH}")


# ================= RUN =================
if __name__ == "__main__":
    train()