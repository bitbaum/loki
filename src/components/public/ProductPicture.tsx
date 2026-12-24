"use client";

import { useEffect, useRef, useState } from "react";
import { Check, MapPin, Pause, Play } from "lucide-react";
import { LokiMark } from "@/components/shell/LokiMark";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  HERO_ASKED,
  HERO_FRAMES,
  HERO_LAST,
  HERO_SAID,
  HERO_STEPS,
  nextHeroFrame,
} from "@/lib/hero-story";

/**
 * What Loki does, played (redesign PRD R134-13.1): the sentence a person says
 * appears word by word, the steps are ticked, the site grows with them, then a
 * change is asked for on the site and the hours grow.
 *
 * Drawn, not filmed, so it follows light and dark, is sharp at every size and
 * cannot go stale the way a recording does. The story is a list of frames
 * (lib/hero-story). The server sends the last one, the finished picture; the
 * browser plays from there while it is on the screen, with a button to pause.
 * Under reduced motion it stays finished until Play is pressed. It claims
 * nothing about a customer: the caption says it is an example, and the address
 * is the pattern every new site gets. The picture is hidden from assistive
 * tech; the caption says what it shows.
 */
const HOURS = [
  ["Monday to Friday", "06:00 to 18:30"],
  ["Saturday", "07:00 to 16:00"],
  ["Sunday", "Closed"],
] as const;

export function ProductPicture() {
  const [at, setAt] = useState(HERO_LAST);
  // What the person asked for with the button; until then, their motion setting.
  const [asked, setAsked] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const lessMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const playing = asked ?? !lessMotion;
  const frame = HERO_FRAMES[at] ?? HERO_FRAMES[HERO_LAST]!;

  // Off the screen it waits, so a phone does not draw what nobody sees.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(Boolean(entry?.isIntersecting)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || !seen) return;
    const timer = setTimeout(() => setAt(nextHeroFrame), frame.ms);
    return () => clearTimeout(timer);
  }, [playing, seen, at, frame.ms]);

  function toggle() {
    // Play on the finished picture starts the story, not another long wait.
    if (!playing && at === HERO_LAST) setAt(0);
    setAsked(!playing);
  }

  return (
    <figure className="ui-hero-pic">
      <div ref={stage} className="ui-hero-pic-window" aria-hidden="true">
        <div className="ui-hero-pic-talk">
          <Said text={HERO_SAID} count={frame.said} />
          <ul className="ui-hero-pic-steps">
            {HERO_STEPS.map((step, i) => (
              <li key={step} className="ui-hero-pic-part" data-on={frame.steps > i}>
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{step}</span>
              </li>
            ))}
          </ul>
          <Said text={HERO_ASKED} count={frame.asked} />
          <p className="ui-hero-pic-now ui-hero-pic-part" data-on={frame.change !== "none"}>
            {frame.change === "done" ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-status-positive" />
            ) : (
              <span className="ui-hero-pic-pulse" />
            )}
            {frame.change === "done" ? "Changed and online" : "Changing it now"}
          </p>
        </div>

        <div className="ui-hero-pic-browser">
          <div className="ui-hero-pic-address">yourname.orangecat.ch</div>
          <div className="ui-hero-pic-site">
            <div className="ui-hero-pic-site-nav ui-hero-pic-part" data-on={frame.steps > 0}>
              <strong>The bakery</strong>
              <span>Bread</span>
              <span>Hours</span>
              <span>Find us</span>
            </div>
            <div className="ui-hero-pic-site-top ui-hero-pic-part" data-on={frame.steps > 1}>
              <p className="ui-hero-pic-site-title">Fresh bread from six.</p>
              <Loaves />
            </div>
            <div className="ui-hero-pic-site-foot ui-hero-pic-part" data-on={frame.steps > 2}>
              <dl className="ui-hero-pic-hours" data-bigger={frame.change === "done"}>
                {HOURS.map(([day, time]) => (
                  <div key={day}>
                    <dt>{day}</dt>
                    <dd>{time}</dd>
                  </div>
                ))}
              </dl>
              <StreetMap />
            </div>
            <span className="ui-hero-pic-button ui-hero-pic-part" data-on={frame.steps > 3}>
              <LokiMark turns="tiny" size={20} />
            </span>
          </div>
        </div>
      </div>
      <div className="ui-hero-pic-below">
        <button
          type="button"
          className="ui-hero-pic-toggle"
          onClick={toggle}
          aria-label={playing ? "Pause the example" : "Play the example"}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <div className="min-w-0">
          <p className="ui-hero-pic-says" aria-hidden="true">
            {frame.now}
          </p>
          <figcaption className="ui-hero-pic-caption">
            An example: a bakery&rsquo;s site from one sentence, then changed from the site itself.
          </figcaption>
        </div>
      </div>
    </figure>
  );
}

/** What the person says. The words still to come hold their place, so nothing
 *  moves while it is being said. */
function Said({ text, count }: { text: string; count: number }) {
  const words = text.split(" ");
  return (
    <p className="ui-hero-pic-you ui-hero-pic-part" data-on={count > 0}>
      {words.slice(0, count).join(" ")}
      <span className="invisible">
        {count > 0 ? " " : ""}
        {words.slice(count).join(" ")}
      </span>
    </p>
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
