FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend.py main.py ./

ENV PORT=8080
ENV FIREBASE_PROJECT_ID=repvendasapp

CMD ["sh", "-c", "exec gunicorn --bind :${PORT} --workers 1 --threads 8 --timeout 120 main:app"]
