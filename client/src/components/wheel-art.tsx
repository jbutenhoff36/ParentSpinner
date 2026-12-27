const LABELS = ["$5", "Pick dinner", "Movie night", "Extra snack", "Park trip", "$2", "Sleepover", "Stay up late", "Pick lunch", "$1", "Small treat", "Fun activity"];
const COLORS = ["#F59E0B", "#34D399", "#60A5FA", "#F472B6", "#A78BFA", "#FB923C"];
const WORDS = { dominantBaseline: "central", fontSize: 17, fontWeight: 700, fill: "#1C1433" } as const;
const point = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(200 + r * Math.cos(a)).toFixed(1)} ${(200 + r * Math.sin(a)).toFixed(1)}`;
};

/** A picture of the prize wheel for the sign-in screens. It doesn't spin. */
export function WheelArt({ className }: { className?: string }) {
  const step = 360 / LABELS.length;
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden="true" focusable="false">
      <circle cx="200" cy="200" r="198" fill="#2E1F6B" />
      <circle cx="200" cy="200" r="178" fill="#F5C04A" />
      {LABELS.map((label, i) => (
        <g key={label}>
          <path d={`M200 200 L${point(174, (i - 0.5) * step)} A174 174 0 0 1 ${point(174, (i + 0.5) * step)} Z`} fill={COLORS[i % COLORS.length]} stroke="#2E1F6B" strokeWidth="1.5" />
          {/* Words on the left half are turned round so none of them hang upside down. */}
          {i * step > 180
            ? <text transform={`rotate(${i * step + 90} 200 200)`} x="34" y="200" textAnchor="start" {...WORDS}>{label}</text>
            : <text transform={`rotate(${i * step - 90} 200 200)`} x="366" y="200" textAnchor="end" {...WORDS}>{label}</text>}
        </g>
      ))}
      {Array.from({ length: 18 }, (_, i) => {
        const [x, y] = point(188, i * 20 + 10).split(" ");
        return <circle key={i} cx={x} cy={y} r="4.5" fill="#FFF7DB" />;
      })}
      <circle cx="200" cy="200" r="34" fill="#17102F" stroke="#F5C04A" strokeWidth="4" />
      <circle cx="200" cy="200" r="14" fill="#8B5CF6" />
      <path d="M200 120 L220 172 L200 162 L180 172 Z" fill="#17102F" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}
