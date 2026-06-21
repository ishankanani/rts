import network, time, urequests, ujson

print("Starting WiFi...")
w = network.WLAN(network.STA_IF)
w.active(True)
w.connect("S26", "Miraj@5634")

for i in range(20):
    if w.isconnected():
        print("WiFi OK:", w.ifconfig()[0])
        break
    print(".", end="")
    time.sleep(1)
else:
    print("WiFi FAILED - check hotspot name/password")
    raise SystemExit

print("Testing NFC scan API...")
try:
    r = urequests.post(
        "https://rts-nine-cyan.vercel.app/api/attendance/scan",
        data=ujson.dumps({"deviceToken": "pico-rts-device-secret-123", "cardUid": "B9C8D7E6"}),
        headers={"Content-Type": "application/json"}
    )
    print("Response:", r.text)
    r.close()
    print("TEST COMPLETE!")
except Exception as e:
    print("Error:", e)
