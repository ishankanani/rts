import ujson
import urequests
import utime
import network
from machine import Pin, UART
from config import (
    WIFI_SSID, WIFI_PASSWORD, WIFI_TIMEOUT,
    API_BASE_URL, DEVICE_TOKEN,
    UART_ID, UART_TX, UART_RX, UART_BAUD,
    SCAN_COOLDOWN
)

# ─── Hardware ────────────────────────────────────────────
led  = Pin("LED", Pin.OUT)
uart = UART(UART_ID, baudrate=UART_BAUD, tx=Pin(UART_TX), rx=Pin(UART_RX))

SCAN_URL  = API_BASE_URL + "/api/attendance/scan"
last_scan = {}   # {uid: timestamp} — cooldown tracker


def blink(count, fast=True):
    delay = 0.08 if fast else 0.35
    for _ in range(count):
        led.on();  utime.sleep(delay)
        led.off(); utime.sleep(delay)


def ensure_wifi():
    wlan = network.WLAN(network.STA_IF)
    if wlan.isconnected():
        return True

    print("Reconnecting to WiFi...")
    wlan.active(True)
    wlan.connect(WIFI_SSID, WIFI_PASSWORD)

    for _ in range(WIFI_TIMEOUT * 2):
        if wlan.isconnected():
            print("WiFi reconnected:", wlan.ifconfig()[0])
            return True
        utime.sleep(0.5)

    print("WiFi failed")
    return False


def handle_scan(uid):
    uid = uid.strip().upper()
    if len(uid) < 4:
        return

    now = utime.time()
    if uid in last_scan and (now - last_scan[uid]) < SCAN_COOLDOWN:
        return                          # ignore duplicate within cooldown window
    last_scan[uid] = now

    print(f"Card: {uid}")

    if not ensure_wifi():
        print("No WiFi — cannot send scan")
        blink(6, fast=True)             # rapid = no network
        return

    try:
        payload = ujson.dumps({"deviceToken": DEVICE_TOKEN, "cardUid": uid})
        resp = urequests.post(
            SCAN_URL,
            data=payload,
            headers={"Content-Type": "application/json"}
        )
        data = resp.json()
        resp.close()
        print(data.get("message", str(data)))

        if data.get("success"):
            blink(3, fast=True)         # ···  success
        elif data.get("already"):
            blink(2, fast=False)        # — —  already marked
        else:
            blink(1, fast=False)        # —    rejected / error

    except Exception as e:
        print("Request error:", e)
        blink(5, fast=True)             # rapid = request failed


# ─── Ready ───────────────────────────────────────────────
print("Attendance Scanner Ready")
blink(2, fast=True)

# ─── Main loop ───────────────────────────────────────────
while True:
    if uart.any():
        try:
            raw = uart.readline()
            if raw:
                handle_scan(raw.decode("utf-8"))
        except Exception as e:
            print("UART error:", e)

    utime.sleep_ms(50)
