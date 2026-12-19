import Link from "next/link";
import { Magnetic, Spotlight, Tilt } from "../components/motion-primitives";

export default function InstallPage() {
  return <main id="main-content" className="page-shell alerts-page">
    <p className="eyebrow">PaisaBasket on your phone</p>
    <h1>Your basket, one tap away.</h1>
    <p>Add PaisaBasket to your home screen to open it like an app.</p>
    <div className="live-grid">
      <Tilt rotationFactor={4}><section className="live-card mp-spotlight-parent"><Spotlight size={200} color="rgba(16, 185, 129, 0.12)" /><h2>Android</h2><p>Open this site in Chrome. Tap the three-dot menu, then <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p></section></Tilt>
      <Tilt rotationFactor={4}><section className="live-card mp-spotlight-parent"><Spotlight size={200} color="rgba(16, 185, 129, 0.12)" /><h2>iPhone and iPad</h2><p>Open this site in Safari. Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Turn on <strong>Open as Web App</strong> if shown.</p></section></Tilt>
    </div>
    <p>Internet access is required to fetch prices and compare baskets. Browser notifications depend on your browser; background push notifications are not configured.</p>
    <Magnetic>
      <Link className="primary-button" style={{ maxWidth: "260px" }} href="/#basket">Build your basket <span aria-hidden="true">→</span></Link>
    </Magnetic>
  </main>;
}
