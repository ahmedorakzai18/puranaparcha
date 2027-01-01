type BrandLogoProps = {
  className?: string;
  "aria-hidden"?: boolean;
};

export default function BrandLogo({
  className = "h-6 w-6 shrink-0",
  "aria-hidden": ariaHidden = true,
}: BrandLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden={ariaHidden}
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
  );
}
