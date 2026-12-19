"use client";

import { useEffect, useState } from "react";
import type { FraudAlert } from "@/lib/fraud-alerts";
import { AnimatedGroup, Spotlight } from "./motion-primitives";

export function FraudAlertPanel({ alerts, title = "Fraud and deal alerts" }: { alerts: FraudAlert[]; title?: string }) {
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notifyEnabled || !alerts.length || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const timer = setTimeout(() => {
      try {
        const key = "paisabasket:fraud-alerts-seen:v1";
        const seen = new Set<string>(JSON.parse(sessionStorage.getItem(key) ?? "[]"));
        const fresh = alerts.filter(alert => !seen.has(`${alert.id}:${alert.detail}`));
        if (!fresh.length) return;
        fresh.forEach(alert => seen.add(`${alert.id}:${alert.detail}`));
        sessionStorage.setItem(key, JSON.stringify([...seen].slice(-100)));
        new Notification("PaisaBasket: review before paying", { body: fresh[0].title, tag: "paisabasket-fraud-alert" });
      } catch { setNotice("Browser alerts are unavailable; warnings remain visible here."); }
    }, 0);
    return () => clearTimeout(timer);
  }, [alerts, notifyEnabled]);

  async function enableNotifications() {
    if (typeof Notification === "undefined" || !window.isSecureContext) {
      setNotice("Browser alerts require notification support and HTTPS or localhost."); return;
    }
    const permission = await Notification.requestPermission();
    setNotifyEnabled(permission === "granted");
    setNotice(permission === "granted" ? "Browser alerts enabled while this page is open." : "Browser alerts are off; warnings remain visible here.");
  }

  return <section className="fraud-alert-panel mp-spotlight-parent" aria-label={title}>
    <Spotlight size={260} color="rgba(16, 185, 129, 0.1)" />
    <div className="fraud-alert-heading"><div><p className="eyebrow">Evidence, before payment</p><h2>{title}</h2></div><button type="button" onClick={enableNotifications} disabled={notifyEnabled}>{notifyEnabled ? "Browser alerts on" : "Enable browser alerts"}</button></div>
    <p className="small-note">These checks flag price and payment risks; they do not determine whether a merchant committed fraud. Browser alerts run while this page is open.</p>
    {notice && <p role="status">{notice}</p>}
    {alerts.length ? (
      <AnimatedGroup preset="slide" stagger={0.05}>
        <ul className="fraud-alert-list">{alerts.map(alert => <li key={alert.id} className={`fraud-alert ${alert.level}`}><strong>{alert.level === "stop" ? "Stop and check" : alert.level === "check" ? "Check this deal" : "Good to know"}: {alert.title}</strong><p>{alert.detail}</p></li>)}</ul>
      </AnimatedGroup>
    ) : <p>No pricing flags found in the data checked. Confirm the merchant and final amount before paying.</p>}
  </section>;
}
