# Phase 2: your own cloud phones (not built yet)

Goal: more than 20 phones at once, real calls with camera and microphone, and phones that stay on,
like GeeLark, but on your own server.

Plan you picked: Oracle Cloud Always Free, Arm (Ampere A1) machine, running Android in containers
(Redroid), driven by the same Appium script in `devices/android/run.mjs`.

Before building, check on Oracle's own pricing page:
- how many Arm cores and how much memory Always Free gives today,
- whether your home region has free Arm capacity (it is often full),
- the monthly free network traffic.
Each Android container needs about 2 GB of memory, so the free machine's memory sets the phone count.

Rules that stay the same: real Android images only, no fake IMEI or MAC, no proxy rotation, one test
account per phone, test server only, kill switch and auto-stop on.
