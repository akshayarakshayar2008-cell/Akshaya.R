# GIRLSAFE
**IoT-Based Real-Time GPS Tracking and Safety Monitoring System for School Girls**

GIRLSAFE is a complete full-stack web application built with HTML, CSS, JavaScript, Node.js, Express, SQLite, Leaflet, and OpenStreetMap. It runs **100% in software simulation mode** so you can demonstrate and test every feature without purchasing any hardware first.

## Features
- **Administrator Login**: Secure salted `scrypt` password hashing and signed `HttpOnly` session cookies (`admin` / `Girlsafe@2026`).
- **Live Safety Dashboard**: Displays Total Students, Active Students, Emergency Alerts, and Safe Students.
- **Student & Parent Management**: Add, view, edit, and delete student and parent emergency contact details.
- **GPS Simulation Without Hardware**: Interactive Leaflet + OpenStreetMap map with `Start Simulation`, `Stop Simulation`, `Update Location`, and clear `DEMO GPS DATA - HARDWARE NOT CONNECTED` indicators.
- **SOS Emergency & Notifications**: Trigger demonstration SOS alerts saved to SQLite with student name, emergency status, date, time, and live notification panel.
- **Location History**: Filterable coordinate history table (`Latitude`, `Longitude`, `Date`, `Time`, `Student Name`).
- **Safe Zone Monitoring**: Configure school campus radius and detect inside/outside safe zone status with demo warnings.
- **Bilingual English & Kannada**: Instant switching across all headings, buttons, labels, and notifications.
- **Future Hardware Integration Ready**: Dedicated endpoints in `backend/hardware/` for ESP32, NEO-6M GPS, SIM800L GSM, and physical SOS push button.

## Quick Start
1. Open terminal in `C:\Users\Admin\.gemini\antigravity\scratch\girlsafe` (or double-click `start.bat`).
2. Run `npm start`
3. Open `http://localhost:3000` in your browser.
4. Log in with username `admin` and password `Girlsafe@2026` (change password anytime in Settings).
