import json, os, random, time
import paho.mqtt.client as mqtt

HOST = os.getenv("MQTT_HOST", "mosquitto")
USER = os.getenv("MQTT_USER")
PASS = os.getenv("MQTT_PASS")
TOPIC = os.getenv("MQTT_TOPIC", "copd/patient1/data")
DEVICE = os.getenv("SIM_DEVICE_ID", "SIM_01")
PATIENT = os.getenv("SIM_PATIENT_ID", "")

client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.username_pw_set(USER, PASS)
client.connect(HOST, 1883)
client.loop_start()

while True:
    spo2 = random.randint(89, 99)
    payload = {
        "device": DEVICE,
        "ready": 1,
        "max_ready": 1,
        "rr": random.randint(12, 26),
        "hr": random.randint(65, 105),
        "spo2": spo2,
        "temp": round(random.uniform(36.3, 37.6), 1),
        "alert": 1 if spo2 < 92 else 0,
        "message": "SPO2 THAP" if spo2 < 92 else "",
    }
    if PATIENT:
        payload["patient_id"] = PATIENT
    client.publish(TOPIC, json.dumps(payload))
    print("sent", payload, flush=True)
    time.sleep(5)
