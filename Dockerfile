FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && mkdir /data
COPY server.py match_views.py cricket.py companion.py provider.py alerts.py database.py postgres.sql schema.sql ./
COPY static static
ENV HOST=0.0.0.0 PORT=8080 DB_PATH=/data/match.db
EXPOSE 8080
CMD ["python","server.py"]
