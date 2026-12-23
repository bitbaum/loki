/**
 * The picture a chat shows when someone sends a site's link: the site's name
 * and line in its own colours, with its look's shape. 1200×630, the size
 * WhatsApp, Slack and the rest crop least.
 */
import { siteSpecSchema, siteThemeSchema } from "@bitbaum/sitekit";
import { SITE_LOOKS, lookOfTheme } from "@/lib/sites/looks";

/** The last segment of the picture's address, under the site's own path. */
export const SITE_CARD = "share.png";

export async function siteCard(input: { spec: unknown; theme: unknown }): Promise<Response | null> {
  const spec = siteSpecSchema.safeParse(input.spec);
  if (!spec.success) return null;
  const parsed = siteThemeSchema.safeParse(input.theme ?? SITE_LOOKS.studio.theme);
  const { palette } = parsed.success ? parsed.data : SITE_LOOKS.studio.theme;
  const { name, tagline } = spec.data.chrome;
  const look = lookOfTheme(input.theme);
  // The picture renderer knows one radius for all corners; a disc or a block
  // stands for the looks whose shape has more.
  const round = look !== "studio" && look !== "slate";
  const { ImageResponse } = await import("next/og");
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: palette.surfaceRaised,
        color: palette.fgPrimary,
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 620,
          height: 620,
          right: -170,
          bottom: -230,
          borderRadius: round ? 310 : look === "slate" ? 60 : 0,
          background: palette.accent,
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          width: 800,
          padding: "0 0 0 80px",
        }}
      >
        <div
          style={{
            fontSize: name.length > 22 ? 76 : 104,
            fontWeight: 700,
            letterSpacing: "-0.03em",
            lineHeight: 1.05,
          }}
        >
          {name.slice(0, 60)}
        </div>
        <div style={{ marginTop: 28, fontSize: 40, lineHeight: 1.3, color: palette.fgSecondary }}>
          {tagline.length > 110 ? `${tagline.slice(0, 109)}…` : tagline}
        </div>
      </div>
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=300" } },
  );
}
