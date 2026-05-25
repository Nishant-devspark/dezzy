import cv2
import os
import sys
import time
import subprocess
import json
import numpy as np
from deepface import DeepFace
import ctypes

OWNER_FACE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "owner_faces")
SECURITY_CONFIG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "security_config.json")

def load_config():
    if os.path.exists(SECURITY_CONFIG):
        with open(SECURITY_CONFIG, 'r') as f:
            return json.load(f)
    return {"owner_registered": False, "security_enabled": True}

def save_config(config):
    with open(SECURITY_CONFIG, 'w') as f:
        json.dump(config, f, indent=2)

def register_owner():
    """Owner ka face register karo"""
    os.makedirs(OWNER_FACE_DIR, exist_ok=True)
    
    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("Camera open nahi hua!")
        return False
    
    print("Owner Registration: 5 photos li jayengi...")
    print("Camera ke saamne baitho. 3 seconds mein shuru hoga...")
    time.sleep(3)
    
    photos_taken = 0
    required_photos = 5
    
    while photos_taken < required_photos:
        ret, frame = cap.read()
        if not ret:
            continue
        
        cv2.imshow("Owner Registration - Press SPACE to capture", frame)
        
        key = cv2.waitKey(1) & 0xFF
        if key == ord(' '):
            photo_path = os.path.join(OWNER_FACE_DIR, f"owner_{photos_taken}.jpg")
            cv2.imwrite(photo_path, frame)
            photos_taken += 1
            print(f"Photo {photos_taken}/{required_photos} li gayi!")
            time.sleep(0.5)
        elif key == ord('q'):
            break
    
    cap.release()
    cv2.destroyAllWindows()
    
    if photos_taken >= required_photos:
        config = load_config()
        config["owner_registered"] = True
        save_config(config)
        print("Owner registration successful!")
        return True
    return False

def verify_face():
    """Face verify karo — Owner hai ya stranger"""
    config = load_config()
    
    if not config.get("owner_registered"):
        print("Owner registered nahi hai — pehle register karo!")
        return "unregistered"
    
    if not os.path.exists(OWNER_FACE_DIR):
        return "unregistered"
    
    owner_photos = [f for f in os.listdir(OWNER_FACE_DIR) if f.endswith('.jpg')]
    if not owner_photos:
        return "unregistered"
    
    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        return "camera_error"
    
    print("Face verification shuru ho rahi hai...")
    
    verified = False
    attempts = 0
    max_attempts = 30  # 30 frames try karega
    
    while attempts < max_attempts:
        ret, frame = cap.read()
        if not ret:
            attempts += 1
            continue
        
        cv2.imshow("DAZZY Security - Face Verification", frame)
        cv2.waitKey(1)
        
        # Temp file mein save karo
        temp_path = "temp_face.jpg"
        cv2.imwrite(temp_path, frame)
        
        # Owner ke har photo se compare karo
        match_count = 0
        for owner_photo in owner_photos[:3]:  # 3 photos se compare
            try:
                result = DeepFace.verify(
                    img1_path=temp_path,
                    img2_path=os.path.join(OWNER_FACE_DIR, owner_photo),
                    model_name="VGG-Face",
                    enforce_detection=False
                )
                if result["verified"]:
                    match_count += 1
            except:
                pass
        
        if match_count >= 2:  # 2 photos se match = owner
            verified = True
            break
        
        attempts += 1
        time.sleep(0.1)
    
    cap.release()
    cv2.destroyAllWindows()
    
    # Temp file delete karo
    try:
        os.remove("temp_face.jpg")
    except:
        pass
    
    return "owner" if verified else "stranger"

def handle_stranger():
    """Stranger detect hone pe action lo"""
    print("STRANGER DETECTED! Security action shuru...")
    
    # Owner ko WhatsApp pe notify karo (optional)
    # Screenshot lo evidence ke liye
    import pyautogui
    screenshot_path = os.path.join(os.path.expanduser("~"), "Desktop", "security_alert.png")
    pyautogui.screenshot(screenshot_path)
    
    # 10 second ka countdown dikhao
    for i in range(10, 0, -1):
        print(f"Unauthorized access! Shutting down in {i}...")
        time.sleep(1)
    
    # PC shutdown karo
    subprocess.run("shutdown /s /t 0", shell=True)

def startup_check():
    """PC start hone pe face check karo"""
    config = load_config()
    
    if not config.get("security_enabled"):
        print("Security disabled hai")
        return True
    
    if not config.get("owner_registered"):
        print("Owner registered nahi — security skip")
        return True
    
    print("DAZZY Security: Face verification shuru ho rahi hai...")
    
    result = verify_face()
    
    if result == "owner":
        print("✅ Owner verified! Welcome back, Nishant!")
        return True
    elif result == "stranger":
        print("❌ Unauthorized access detected!")
        handle_stranger()
        return False
    else:
        print(f"Security check result: {result} — continuing...")
        return True

if __name__ == "__main__":
    if len(sys.argv) > 1:
        command = sys.argv[1]
        
        if command == "register":
            register_owner()
        
        elif command == "verify":
            result = verify_face()
            print(f"Result: {result}")
            if result == "stranger":
                handle_stranger()
        
        elif command == "startup":
            success = startup_check()
            sys.exit(0 if success else 1)
        
        elif command == "disable":
            config = load_config()
            config["security_enabled"] = False
            save_config(config)
            print("Security disabled")
        
        elif command == "enable":
            config = load_config()
            config["security_enabled"] = True
            save_config(config)
            print("Security enabled")
    else:
        startup_check()