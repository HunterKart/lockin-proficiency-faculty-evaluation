FROM python:3.12.10-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Runtime deps required by WeasyPrint, ONNX tooling, and other native wheels.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libffi8 \
    libcairo2 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    fonts-dejavu-core \
    libjpeg62-turbo \
    libpng16-16 \
    libgomp1 \
  && rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV VIRTUAL_ENV=/opt/venv
ENV PATH="${VIRTUAL_ENV}/bin:${PATH}"
ENV HF_HOME=/opt/huggingface \
    HUGGINGFACE_HUB_CACHE=/opt/huggingface/hub \
    SENTENCE_TRANSFORMERS_HOME=/opt/huggingface/sentence-transformers

# Pin pip & pip-tools to keep installs reproducible before syncing project deps.
RUN pip install --no-cache-dir --default-timeout=1200 --retries 5 pip==25.0.1 pip-tools==7.5.1

ARG REQUIREMENTS_FILE=requirements.txt
COPY ${REQUIREMENTS_FILE} ./requirements.txt
RUN pip install --no-cache-dir --default-timeout=1200 --retries 5 -r requirements.txt

COPY . .
RUN mkdir -p "${HF_HOME}" "${HUGGINGFACE_HUB_CACHE}" "${SENTENCE_TRANSFORMERS_HOME}"
RUN python scripts/bootstrap_analysis_keyphrase_assets.py

EXPOSE 8000

CMD ["gunicorn","--bind","0.0.0.0:8000","-k","uvicorn.workers.UvicornWorker","app.main:app"]
