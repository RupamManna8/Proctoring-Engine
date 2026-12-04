import cv2
import numpy as np
import time
from ultralytics import YOLO
from google.protobuf import message_factory, symbol_database
import mediapipe as mp
from scipy.spatial import distance as dist


if not hasattr(message_factory.MessageFactory, "GetPrototype"):
    def _message_factory_get_prototype(self, descriptor):
        return message_factory.GetMessageClass(descriptor)

    message_factory.MessageFactory.GetPrototype = _message_factory_get_prototype


_symbol_database = symbol_database.Default()
if not hasattr(_symbol_database, "GetPrototype"):
    def _symbol_database_get_prototype(self, descriptor):
        return message_factory.GetMessageClass(descriptor)

    symbol_database.SymbolDatabase.GetPrototype = _symbol_database_get_prototype

# ================= INIT =================

# 🔥 Better model (more accurate than yolov8n)
model = YOLO(r"D:\InterviewApp\yolov8s.pt")  # or yolov8m.pt for even better accuracy

mp_face = mp.solutions.face_detection
face_detector = mp_face.FaceDetection(min_detection_confidence=0.6)

PHONE_CLASS_ID = 67
CONF_THRESHOLD = 0.25

# ================= TRACKER =================

class CentroidTracker:
    def __init__(self, max_disappeared=20):
        self.nextObjectID = 0
        self.objects = {}
        self.disappeared = {}
        self.max_disappeared = max_disappeared

    def register(self, centroid):
        self.objects[self.nextObjectID] = centroid
        self.disappeared[self.nextObjectID] = 0
        self.nextObjectID += 1

    def deregister(self, objectID):
        del self.objects[objectID]
        del self.disappeared[objectID]

    def update(self, rects):
        if len(rects) == 0:
            for objectID in list(self.disappeared.keys()):
                self.disappeared[objectID] += 1
                if self.disappeared[objectID] > self.max_disappeared:
                    self.deregister(objectID)
            return self.objects

        inputCentroids = np.zeros((len(rects), 2), dtype="int")

        for (i, (x1, y1, x2, y2)) in enumerate(rects):
            cX = int((x1 + x2) / 2.0)
            cY = int((y1 + y2) / 2.0)
            inputCentroids[i] = (cX, cY)

        if len(self.objects) == 0:
            for i in range(len(inputCentroids)):
                self.register(inputCentroids[i])

        else:
            objectIDs = list(self.objects.keys())
            objectCentroids = list(self.objects.values())

            D = dist.cdist(np.array(objectCentroids), inputCentroids)

            rows = D.min(axis=1).argsort()
            cols = D.argmin(axis=1)[rows]

            usedRows = set()
            usedCols = set()

            for (row, col) in zip(rows, cols):
                if row in usedRows or col in usedCols:
                    continue

                objectID = objectIDs[row]
                self.objects[objectID] = inputCentroids[col]
                self.disappeared[objectID] = 0

                usedRows.add(row)
                usedCols.add(col)

            unusedRows = set(range(D.shape[0])).difference(usedRows)
            unusedCols = set(range(D.shape[1])).difference(usedCols)

            for row in unusedRows:
                objectID = objectIDs[row]
                self.disappeared[objectID] += 1
                if self.disappeared[objectID] > self.max_disappeared:
                    self.deregister(objectID)

            for col in unusedCols:
                self.register(inputCentroids[col])

        return self.objects


tracker = CentroidTracker()

# ================= HELPERS =================

def detect_phone(frame):
    results = model(frame, conf=CONF_THRESHOLD, verbose=False)
    boxes = []

    for r in results:
        for box in r.boxes:
            cls = int(box.cls[0])
            if cls == PHONE_CLASS_ID:
                x1, y1, x2, y2 = map(int, box.xyxy[0])
                boxes.append((x1, y1, x2, y2))

    return boxes


def detect_faces(frame):
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = face_detector.process(rgb)

    boxes = []
    h, w, _ = frame.shape

    if results.detections:
        for det in results.detections:
            bbox = det.location_data.relative_bounding_box

            x1 = int(bbox.xmin * w)
            y1 = int(bbox.ymin * h)
            x2 = int((bbox.xmin + bbox.width) * w)
            y2 = int((bbox.ymin + bbox.height) * h)

            # filter noise
            if (x2 - x1) * (y2 - y1) > 4000:
                boxes.append((x1, y1, x2, y2))

    return boxes


def draw_boxes(frame, boxes, color, label):
    for (x1, y1, x2, y2) in boxes:
        cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
        cv2.putText(frame, label, (x1, y1 - 8),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)

# ================= MAIN =================

def run():
    cap = cv2.VideoCapture(0)
    prev_time = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        frame = cv2.resize(frame, (960, 720))

        # -------- DETECTION --------
        phone_boxes = detect_phone(frame)
        face_boxes = detect_faces(frame)

        # -------- TRACKING --------
        objects = tracker.update(face_boxes)

        # -------- DRAW --------
        draw_boxes(frame, phone_boxes, (0, 0, 255), "PHONE")

        for (objectID, centroid) in objects.items():
            cv2.putText(frame, f"ID {objectID}",
                        (centroid[0] - 10, centroid[1] - 10),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 0), 2)
            cv2.circle(frame, tuple(centroid), 4, (0, 255, 0), -1)

        draw_boxes(frame, face_boxes, (0, 255, 0), "FACE")

        # -------- ALERT LOGIC --------
        if len(objects) > 1:
            cv2.putText(frame, "MULTIPLE PEOPLE DETECTED",
                        (10, 30), cv2.FONT_HERSHEY_SIMPLEX,
                        0.8, (0, 0, 255), 2)

        if len(phone_boxes) > 0:
            cv2.putText(frame, "PHONE DETECTED",
                        (10, 60), cv2.FONT_HERSHEY_SIMPLEX,
                        0.8, (0, 0, 255), 2)

        # -------- FPS --------
        curr_time = time.time()
        fps = 1 / (curr_time - prev_time + 1e-5)
        prev_time = curr_time

        cv2.putText(frame, f"FPS: {int(fps)}",
                    (10, 90), cv2.FONT_HERSHEY_SIMPLEX,
                    0.6, (255, 255, 0), 2)

        cv2.imshow("Detection System", frame)

        if cv2.waitKey(1) & 0xFF == 27:
            break

    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    run()