import network
import time
from config import WIFI_SSID, WIFI_PASSWORD, WIFI_TIMEOUT

wlan = network.WLAN(network.STA_IF)
wlan.active(True)

if not wlan.isconnected():
    print(f"Connecting to {WIFI_SSID}...")
    wlan.connect(WIFI_SSID, WIFI_PASSWORD)

    start = time.time()
    while not wlan.isconnected():
        if time.time() - start > WIFI_TIMEOUT:
            print("WiFi failed — will retry in main.py")
            break
        time.sleep(0.5)

if wlan.isconnected():
    print("WiFi OK:", wlan.ifconfig()[0])
