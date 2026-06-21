# ─── WiFi ───────────────────────────────────────────────
WIFI_SSID     = "YourWiFiName"
WIFI_PASSWORD = "YourWiFiPassword"
WIFI_TIMEOUT  = 20          # seconds before giving up

# ─── Backend API ─────────────────────────────────────────
API_BASE_URL  = "https://rts-nine-cyan.vercel.app"
DEVICE_TOKEN  = "pico-rts-device-secret-123"  # must match .env

# ─── UART (STM32 → Pico W) ───────────────────────────────
UART_ID   = 0               # UART0
UART_TX   = 0               # GP0
UART_RX   = 1               # GP1
UART_BAUD = 9600


# ─── Timing ──────────────────────────────────────────────
SCAN_COOLDOWN = 3           # ignore same card within N seconds