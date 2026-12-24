import { Check, MapPin } from "lucide-react";
import { LokiMark } from "@/components/shell/LokiMark";

/**
 * What Loki does, in one picture (redesign PRD R134-13.1): the sentence a
 * person says, the steps the work goes through, the site that comes out, and
 * the change asked for on the site itself.
 *
 * Drawn, not captured, so it follows light and dark, is sharp at every size
 * and cannot go stale the way a screenshot does. It plays: the stylesheet
 * brings each part in when its step is done and grows the hours when the
 * change is asked for, and shows the finished picture under reduced motion. It claims nothing about a
 * customer: the caption says it is an example, and the address is the pattern
 * every new site gets. The sentence is the one the box beside it suggests.
 * The picture is hidden from assistive tech; the caption says what it shows.
 */
const HOURS = [
  ["Monday to Friday", "06:00 to 18:30"],
  ["Saturday", "07:00 to 16:00"],
  ["Sunday", "Closed"],
] as const;

const DONE = ["Project set up", "Pages built", "Checked on a phone", "Online"] as const;

export function ProductPicture() {
  return (
    <figure className="ui-hero-pic">
      <div className="ui-hero-pic-window" aria-hidden="true">
        <div className="ui-hero-pic-talk">
          <p className="ui-hero-pic-you">A website for my bakery, with opening hours and a map</p>
          <ul className="ui-hero-pic-steps">
            {DONE.map((step) => (
              <li key={step}>
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{step}</span>
              </li>
            ))}
          </ul>
          <p className="ui-hero-pic-you ui-hero-pic-later">Make the opening hours bigger</p>
          <p className="ui-hero-pic-now ui-hero-pic-later">
            <span className="ui-hero-pic-pulse" />
            Changing it now
          </p>
        </div>

        <div className="ui-hero-pic-browser">
          <div className="ui-hero-pic-address">yourname.orangecat.ch</div>
          <div className="ui-hero-pic-site">
            <div className="ui-hero-pic-site-nav">
              <strong>The bakery</strong>
              <span>Bread</span>
              <span>Hours</span>
              <span>Find us</span>
            </div>
            <div className="ui-hero-pic-site-top">
              <p className="ui-hero-pic-site-title">Fresh bread from six.</p>
              <Loaves />
            </div>
            <div className="ui-hero-pic-site-foot">
              <dl className="ui-hero-pic-hours">
                {HOURS.map(([day, time]) => (
                  <div key={day}>
                    <dt>{day}</dt>
                    <dd>{time}</dd>
                  </div>
                ))}
              </dl>
              <StreetMap />
            </div>
            <span className="ui-hero-pic-button">
              <LokiMark turns="tiny" size={20} />
            </span>
          </div>
        </div>
      </div>
      <figcaption className="ui-hero-pic-caption">
        An example: a bakery&rsquo;s site from one sentence, then changed from the site itself.
      </figcaption>
    </figure>
  );
}

/** Three loaves on a board. */
function Loaves() {
  return (
    <svg viewBox="0 0 240 96" className="ui-hero-pic-loaves" focusable="false">
      <rect x="8" y="80" width="224" height="8" rx="4" className="ui-hero-pic-board" />
      {[
        { x: 18, w: 74, h: 46 },
        { x: 88, w: 86, h: 58 },
        { x: 166, w: 58, h: 38 },
      ].map(({ x, w, h }) => (
        <g key={x} transform={`translate(${x} ${80 - h})`}>
          <path
            d={`M0 ${h}V${h * 0.62}C0 ${h * 0.1} ${w * 0.2} 0 ${w / 2} 0S${w} ${h * 0.1} ${w} ${h * 0.62}V${h}Z`}
            className="ui-hero-pic-crust"
          />
          {[0.28, 0.48, 0.68].map((at) => (
            <path
              key={at}
              d={`M${w * at} ${h * 0.24}q${w * 0.09} ${h * 0.12} ${w * 0.02} ${h * 0.34}`}
              className="ui-hero-pic-score"
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

function StreetMap() {
  return (
    <div className="ui-hero-pic-map">
      <svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" focusable="false">
        <path d="M-5 62C40 48 60 70 165 34" className="ui-hero-pic-river" />
        <path
          d="M20-5L52 95M88-5L74 95M130-5L142 95M-5 24L165 12M-5 84L165 68"
          className="ui-hero-pic-street"
        />
      </svg>
      <MapPin className="ui-hero-pic-pin" />
    </div>
  );
}
