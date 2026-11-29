import grillMark from '../shared/brand/grill.svg?no-inline'

export function Flame({ size = 32 }: { size?: number }) {
  return (
    <img
      src={grillMark}
      width={size}
      height={size}
      alt=""
    />
  )
}

export function Brand() {
  return (
    <span className="brand">
      <Flame />
      <span>Grill</span>
    </span>
  )
}
