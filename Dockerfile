# Python Dockerfile for University Alumni Tracking System
FROM python:3.11-slim

# Prevent Python from writing .pyc files and enable unbuffered logging
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=3000

# Metadata Labels
LABEL maintainer="Osman Parlak" \
      org.opencontainers.image.title="Alumni Tracking System" \
      org.opencontainers.image.authors="Osman Parlak" \
      course="YBSB3001 - Web Programlama" \
      university="İstanbul Üniversitesi" \
      documentation="ddd.md"

WORKDIR /app

# Install system dependencies if required
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Copy and install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application source code
COPY . .

# Ensure logs directory exists and entrypoint script uses LF line endings + executable bit
RUN mkdir -p /app/logs && sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh

# Expose default port (Render injects $PORT dynamically at runtime)
EXPOSE 3000

# Healthcheck configuration (honors dynamic $PORT)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'curl -f http://localhost:${PORT:-3000}/api/health || exit 1'

# Run Alembic migrations at start, then launch Uvicorn on 0.0.0.0:$PORT
CMD ["/app/entrypoint.sh"]
