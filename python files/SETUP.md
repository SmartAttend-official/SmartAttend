# SmartAttend Python Face Recognition Utilities — Setup Guide

These scripts provide offline/desktop facial encoding utilities (`generate_encoding.py`, `test_encoding.py`, `test_live_webcam.py`) backed by `face_recognition` and OpenCV (`FreshFrameStream` low-latency threaded capture).

## 1. Prerequisites
* **Python 3.9 – 3.11** (recommended for prebuilt `dlib` wheels)
* **Windows:** Install [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++** if compiling `dlib` from source, OR use the existing `.venv` at the project root.
* **macOS:** `xcode-select --install && brew install cmake`
* **Linux (Ubuntu/Debian):** `sudo apt install build-essential cmake libopenblas-dev liblapack-dev`

## 2. Install Dependencies
```bash
pip install -r "python files/requirements.txt"
```

## 3. Authentication (Required for Biometric Endpoints)
The backend routes `?action=save_encoding` and `?action=get_encoding` require a Professor or Admin JWT token (`401` without it).

You can provide credentials in either of two ways:
1. **Interactive prompt:** Just run the script — `auth_helper.py` will prompt once for your email and password (and 2FA OTP if enabled).
2. **Environment variables:**
   ```powershell
   $env:SMARTATTEND_EMAIL = "professor@smartattend.edu"
   $env:SMARTATTEND_PASSWORD = "your_password"
   # OR pass an existing JWT directly:
   $env:SMARTATTEND_TOKEN = "your_jwt_token"
   ```

## 4. Running the Scripts
```bash
# Batch-encode student photos under images/students/<STUDENT_ID>/ and upload to Supabase
python "python files/generate_encoding.py"

# Test live mobile IP Webcam stream (with FreshFrameStream buffer lag fix)
python "python files/test_live_webcam.py"
```
