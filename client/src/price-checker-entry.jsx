import PriceCheckerFridgeMobile from "./components/cloud/PriceCheckerFridgeMobile.jsx";
import React, {useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {BrowserMultiFormatReader} from "@zxing/browser";
import {BarcodeFormat, DecodeHintType} from "@zxing/library";
import "./price-checker.css";

const storageKey = "mws:price-checker:credential";
const money = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
const formats = [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.ITF];
const nativeFormats = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "itf"];
const hints = new Map([
  [DecodeHintType.POSSIBLE_FORMATS, formats],
  [DecodeHintType.TRY_HARDER, true]
]);
const fallback = "Ρώτησε στο ταμείο";

async function request(path, {credential, body, signal} = {}) {
  const response = await fetch("/api/price-checker/kiosk/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(credential ? {Authorization: "Bearer " + credential} : {})
    },
    body: JSON.stringify(body || {}),
    signal,
    cache: "no-store"
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(result?.error || fallback), {status: response.status});
  }
  return result;
}

function readPairing() {
  const pairing = new URLSearchParams(location.hash.slice(1)).get("σύνδεση");
  if (pairing) history.replaceState(null, "", location.pathname);
  return pairing;
}

function PriceChecker() {
  const [pairing] = useState(readPairing);
  const [deviceToken, setDeviceToken] = useState(() => pairing ? null : localStorage.getItem(storageKey));
  const [device, setDevice] = useState(null);
  const [connectionError, setConnectionError] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [cameraFacing, setCameraFacing] = useState(null);
  const [activeFacing, setActiveFacing] = useState(null);
  const [manualBarcode, setManualBarcode] = useState("");
  const [reading, setReading] = useState(null);
  const video = useRef(null);
  const clearTimer = useRef(null);
  const lookup = useRef(null);
  const scanBarcode = useRef(null);

  useEffect(() => {
    if (!pairing) return;
    let active = true;
    localStorage.removeItem(storageKey);
    const controller = new AbortController();
    request("pair", {body: {pairing}, signal: controller.signal}).then(result => {
      if (!active) return;
      localStorage.setItem(storageKey, result.deviceToken);
      setDeviceToken(result.deviceToken);
    }).catch(error => {
      if (active) setConnectionError(error.message);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [pairing]);

  useEffect(() => {
    if (!deviceToken) return;
    let active = true;
    let pending = false;
    const controller = new AbortController();
    async function heartbeat() {
      if (pending) return;
      pending = true;
      try {
        const status = await request("status", {credential: deviceToken, signal: controller.signal});
        if (!active) return;
        setDevice(status);
        setConnectionError("");
      } catch (error) {
        if (!active) return;
        if (error.status === 401) {
          localStorage.removeItem(storageKey);
          setDeviceToken(null);
          setDevice(null);
        }
        setReading(null);
        setConnectionError(fallback);
      } finally {
        pending = false;
      }
    }
    heartbeat();
    const timer = setInterval(heartbeat, 25000);
    window.addEventListener("online", heartbeat);
    const offline = () => {
      lookup.current?.abort();
      lookup.current = null;
      setReading(null);
      setConnectionError(fallback);
    };
    window.addEventListener("offline", offline);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("online", heartbeat);
      window.removeEventListener("offline", offline);
    };
  }, [deviceToken]);

  const ready = Boolean(deviceToken && device);
  useEffect(() => {
    if (!ready) return;
    let running = true;
    let stream;
    let controls;
    let scanFrame;
    let previousBarcode;
    let lastSeen = 0;
    setCameraError("");
    setActiveFacing(null);
    setReading(null);

    async function scan(barcode) {
      lookup.current?.abort();
      clearTimeout(clearTimer.current);
      const controller = new AbortController();
      lookup.current = controller;
      setReading({type: "loading"});
      let timedOut = false;
      const limit = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 6000);
      try {
        const price = await request("price", {credential: deviceToken, body: {barcode}, signal: controller.signal});
        if (!running || controller.signal.aborted) return;
        setReading({type: "result", ...price});
      } catch (error) {
        if (!running || lookup.current !== controller || (controller.signal.aborted && !timedOut)) return;
        setReading({type: "error", text: error.status === 404 ? "Ο κωδικός δεν βρέθηκε. " + fallback : fallback});
      } finally {
        clearTimeout(limit);
        if (running && lookup.current === controller && (!controller.signal.aborted || timedOut)) {
          clearTimer.current = setTimeout(() => setReading(null), 30000);
        }
      }
    }

    scanBarcode.current = scan;

    function acceptBarcode(value) {
      const barcode = String(value ?? "").trim();
      if (!running || !/^\d{6,18}$/.test(barcode)) return;
      const now = performance.now();
      const isNew = barcode !== previousBarcode || now - lastSeen > 1800;
      previousBarcode = barcode;
      lastSeen = now;
      if (isNew) scan(barcode);
    }

    async function startFallback(preview) {
      if (!running) return;
      controls = await new BrowserMultiFormatReader(hints, {delayBetweenScanSuccess: 250})
        .decodeFromStream(stream, preview, result => acceptBarcode(result?.getText()));
      if (!running) controls.stop();
    }

    async function startDecoder(preview) {
      let detector;
      try {
        detector = new window.BarcodeDetector({formats: nativeFormats});
      } catch {
        return startFallback(preview);
      }
      preview.srcObject = stream;
      await preview.play();

      async function detectFrame() {
        if (!running) return;
        try {
          if (preview.readyState >= 2) {
            const codes = await detector.detect(preview);
            const code = codes.find(item => /^\d{6,18}$/.test(item.rawValue?.trim()));
            acceptBarcode(code?.rawValue);
          }
        } catch {
          await startFallback(preview).catch(handleCameraError);
          return;
        }
        if (running) scanFrame = requestAnimationFrame(detectFrame);
      }

      scanFrame = requestAnimationFrame(detectFrame);
    }

    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: cameraFacing ? {exact: cameraFacing} : {ideal: "environment"},
            width: {ideal: cameraFacing === "user" ? 1920 : 1280},
            height: {ideal: cameraFacing === "user" ? 1080 : 720}
          },
          audio: false
        });
        if (!running) return stream.getTracks().forEach(track => track.stop());
        const track = stream.getVideoTracks()[0];
        const facing = track?.getSettings?.().facingMode || cameraFacing;
        setActiveFacing(facing || null);
        if (facing === "user" && track?.getCapabilities?.().focusMode?.includes("continuous")) {
          // Fixed-focus cameras can still scan using the browser's defaults.
          track.applyConstraints({advanced: [{focusMode: "continuous"}]}).catch(() => {});
        }
        await startDecoder(video.current);
      } catch {
        handleCameraError();
      }
    }

    function handleCameraError() {
      stream?.getTracks().forEach(track => track.stop());
      if (running) setCameraError(cameraFacing === "user"
        ? "Η μπροστινή κάμερα δεν άνοιξε."
        : "Η πίσω κάμερα δεν άνοιξε.");
    }

    startCamera();
    return () => {
      running = false;
      scanBarcode.current = null;
      cancelAnimationFrame(scanFrame);
      controls?.stop();
      stream?.getTracks().forEach(track => track.stop());
      lookup.current?.abort();
      clearTimeout(clearTimer.current);
    };
  }, [deviceToken, ready, cameraAttempt, cameraFacing]);

  const nextFacing = (activeFacing || cameraFacing) === "user" ? "environment" : "user";

  return <main className="price-checker">
    <header>
      <span>{device?.storeName || "MyWorkStation"}</span>
      <h1>Έλεγχος τιμής</h1>
    </header>
    {!ready && <p role="status">{connectionError || (pairing || deviceToken
      ? "Σύνδεση με το κατάστημα…" : "Χρειάζεται σύνδεση του tablet από το BackOffice.")}</p>}
    {ready && <>
      <p className="checker-instruction">Σκάναρε το barcode για να δεις την τιμή.</p>
      <button type="button" onClick={() => {
        setCameraFacing(nextFacing);
        setCameraAttempt(value => value + 1);
      }}>
        {nextFacing === "user" ? "Μπροστινή κάμερα" : "Πίσω κάμερα"}
      </button>
      <div className="checker-scan-area" data-reading={Boolean(reading)}>
        <div className="checker-viewfinder" hidden={Boolean(cameraError)}>
          <video ref={video} muted autoPlay playsInline aria-label="Κάμερα barcode"/>
        </div>
        <section className="checker-result" aria-live="polite">
          {reading?.type === "loading" && <p>Έλεγχος τιμής…</p>}
          {reading?.type === "error" && <p>{reading.text}</p>}
          {reading?.type === "result" && <>
            <h2>{reading.name}</h2>
            <strong>{money.format(reading.price)}</strong>
            {reading.onOffer && <p>Προσφορά · Αρχική τιμή {money.format(reading.regularPrice)}</p>}
          </>}
        </section>
      </div>
      {(cameraError || connectionError) && <div role="status">
        <p>{cameraError || connectionError}</p>
        {cameraError && <button type="button" onClick={() => setCameraAttempt(value => value + 1)}>Άνοιγμα κάμερας</button>}
      </div>}
      <form className="checker-manual" onSubmit={event => {
        event.preventDefault();
        const barcode = manualBarcode.trim();
        if (/^\d{6,18}$/.test(barcode)) scanBarcode.current?.(barcode);
      }}>
        <label htmlFor="checker-barcode">Barcode προϊόντος</label>
        <div>
          <input id="checker-barcode" inputMode="numeric" autoComplete="off" required
            pattern="[0-9]{6,18}" maxLength={18} value={manualBarcode}
            onChange={event => setManualBarcode(event.target.value)} />
          <button type="submit">Έλεγχος τιμής</button>
        </div>
      </form>
    </>}
  </main>;
}

const fridgeTransfer = new URLSearchParams(location.hash.slice(1)).get("fridge-scan");
if (fridgeTransfer !== null) history.replaceState(null, "", location.pathname + location.search);
document.title = fridgeTransfer === null ? "MyWorkStation · Έλεγχος τιμής" : "MyWorkStation · Barcode ψυγείου";
createRoot(document.getElementById("root")).render(fridgeTransfer === null ? <PriceChecker/> : <PriceCheckerFridgeMobile token={fridgeTransfer}/>);
