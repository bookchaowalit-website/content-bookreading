FROM python:3.11-slim

WORKDIR /app

# Install system dependencies for OCR, image processing, and Playwright
RUN apt-get update && apt-get install -y --no-install-recommends \
    # OCR & Image processing
    libxml2-dev \
    libxslt-dev \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    # Thai letters drawn on manga pages, and what places their vowels
    fonts-tlwg-loma-otf \
    libfribidi0 \
    # Playwright dependencies (minimal set)
    libnss3 \
    libnspr4 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libdbus-1-3 \
    libxkbcommon0 \
    libatspi2.0-0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    libgbm1 \
    libasound2 \
    libpango-1.0-0 \
    libcairo2 \
    libx11-xcb1 \
    libxcb-dri3-0 \
    libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements and install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes -r requirements.txt
# Without this font every Thai letter on a manga page is an empty box, and nothing else would say so
RUN python -c "from PIL import ImageFont; ImageFont.truetype('/usr/share/fonts/opentype/tlwg/Loma.otf', 20)"

# Install Playwright browsers with dependencies, outside root's home so the app user can run them
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN playwright install chromium
# Note: We already installed deps above, but this ensures they're all present
RUN playwright install-deps chromium || true

# Copy application code
COPY . .

# Never run as root. EasyOCR downloads its models into the user's home on first use.
RUN useradd --create-home --uid 1001 app && chown -R app /app
USER app

EXPOSE 8000

CMD ["python", "serve.py"]
