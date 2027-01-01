import { ImageResponse } from "next/og";
import { INDEPENDENCE_NOTICE, SITE_NAME, SITE_TAGLINE } from "@/lib/catalog";

export const alt = `${SITE_NAME} — Student-built archive for university past papers`;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

/**
 * Single reusable branded Open Graph / Twitter card image generated statically
 * at build time using Next.js built-in ImageResponse. No external APIs,
 * university logos, endorsement claims, fake scans, or fabricated counts.
 */
export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#141416",
          color: "#f1f1f3",
          padding: "72px 84px",
          fontFamily: "system-ui, -apple-system, sans-serif",
          borderTop: "10px solid #ffa31a",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "20px",
          }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 64 64"
            width="64"
            height="64"
            fill="none"
          >
            <path
              d="M10 10C10 7.8 11.8 6 14 6H38L54 22V54C54 56.2 52.2 58 50 58H14C11.8 58 10 56.2 10 54V10Z"
              fill="#F59E0B"
            />
            <path
              d="M38 6V18C38 20.2 39.8 22 42 22H54L38 6Z"
              fill="#171717"
            />
            <path
              d="M20 20H34C40.1 20 44 23.6 44 29C44 34.4 40.1 38 34 38H27V48H20V20ZM27 26V32H33.5C35.8 32 37.2 30.8 37.2 29C37.2 27.2 35.8 26 33.5 26H27Z"
              fill="#171717"
            />
          </svg>
          <div
            style={{
              fontSize: "24px",
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#ffb94d",
              display: "flex",
            }}
          >
            Student-built archive
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "960px",
          }}
        >
          <div
            style={{
              fontSize: "84px",
              fontWeight: 700,
              lineHeight: 1.05,
              letterSpacing: "-0.025em",
              color: "#f1f1f3",
              display: "flex",
            }}
          >
            {SITE_NAME}
          </div>
          <div
            style={{
              fontSize: "34px",
              fontWeight: 400,
              lineHeight: 1.35,
              color: "#cfcfd6",
              display: "flex",
            }}
          >
            {SITE_TAGLINE}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "24px",
            borderTop: "2px solid #2d2d33",
            paddingTop: "24px",
            fontSize: "19px",
            color: "#a1a1aa",
          }}
        >
          <div style={{ display: "flex", maxWidth: "820px" }}>
            {INDEPENDENCE_NOTICE}
          </div>
          <div
            style={{
              display: "flex",
              color: "#ffa31a",
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            Independent
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
