export function Flame({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M24 2c3 9 14 11 16 22 3 12-5 21-16 21S6 37 7 28c1-6 5-11 10-16-1 6 1 8 3 9 4-5 6-12 4-19Z"
        fill="#FF5A1F"
      />
      <path
        d="M25 21c2 5 9 7 9 13a10 10 0 0 1-20 0c0-4 3-7 6-9 0 3 2 4 2 4l3-8Z"
        fill="#FFB463"
      />
      <circle
        cx="20"
        cy="34"
        r="1.4"
        fill="#4C1D10"
      />
      <circle
        cx="28"
        cy="34"
        r="1.4"
        fill="#4C1D10"
      />
      <path
        d="M22 37c1.1 1.6 2.9 1.6 4 0"
        stroke="#4C1D10"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M16 36h1m14 0h1"
        stroke="#FF7043"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Brand() {
  return (
    <span className="brand">
      <Flame />
      <span>
        grill<span className="brand-dot">.</span>
      </span>
    </span>
  )
}
