ARG BASE_IMAGE=python:3.10-slim

FROM ${BASE_IMAGE} AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /build

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    build-essential \
    gcc \
    g++ \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

RUN python -m venv /opt/venv && \
    . /opt/venv/bin/activate && \
    pip install --upgrade pip setuptools wheel && \
    pip install --prefer-binary -r requirements.txt

FROM ${BASE_IMAGE} AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive \
    HOST=0.0.0.0 \
    PORT=8000 \
    OMP_NUM_THREADS=2 \
    OPENBLAS_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    GAZE_MODEL_PATH=/app/Models/gaze_xgb2.pkl \
    PHONE_MODEL_PATH=/app/Models/yolov8s.pt \
    PATH=/opt/venv/bin:$PATH

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --system --create-home --home-dir /home/appuser --shell /usr/sbin/nologin appuser

COPY --from=builder --chown=appuser:appuser /opt/venv /opt/venv
RUN python -c "import mediapipe as mp; mp.solutions.pose.Pose(model_complexity=0); mp.solutions.face_mesh.FaceMesh(); mp.solutions.face_detection.FaceDetection()"

COPY app.py ./app.py
COPY guide_thresholds.json ./guide_thresholds.json
COPY config ./config
COPY services ./services
COPY utils ./utils
COPY Models ./Models

RUN mkdir -p /app/logs/snapshots /app/calibrations /app/temp && \
    chown -R appuser:appuser /app /home/appuser

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"

CMD ["gunicorn", "-k", "eventlet", "-w", "1", "--timeout", "120", "--bind", "0.0.0.0:8000", "app:app"]