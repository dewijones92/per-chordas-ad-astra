const SUN =
  '60,10 64.02,25 75,14.02 70.98,29.02 85.98,25 75,35.98 90,40 75,44.02 85.98,55 70.98,50.98 75,65.98 64.02,55 60,70 55.98,55 45,65.98 49.02,50.98 34.02,55 45,44.02 30,40 45,35.98 34.02,25 49.02,29.02 45,14.02 55.98,25';

export function UnionFlag() {
  return (
    <svg className="flag" viewBox="0 0 60 30" width="32" height="16" aria-hidden="true">
      <clipPath id="union-flag-counterchange">
        <path d="M30 15h30v15zv15H0zH0V0zV0h30z" />
      </clipPath>
      <path fill="#012169" d="M0 0h60v30H0z" />
      <path stroke="#fff" strokeWidth="6" d="M0 0l60 30M60 0L0 30" />
      <path
        stroke="#c8102e"
        strokeWidth="4"
        clipPath="url(#union-flag-counterchange)"
        d="M0 0l60 30M60 0L0 30"
      />
      <path stroke="#fff" strokeWidth="10" d="M30 0v30M0 15h60" />
      <path stroke="#c8102e" strokeWidth="6" d="M30 0v30M0 15h60" />
    </svg>
  );
}

export function TaiwanFlag() {
  return (
    <svg className="flag" viewBox="0 0 240 160" width="24" height="16" aria-hidden="true">
      <path fill="#fe0000" d="M0 0h240v160H0z" />
      <path fill="#000095" d="M0 0h120v80H0z" />
      <polygon fill="#fff" points={SUN} />
      <circle cx="60" cy="40" r="17" fill="#000095" />
      <circle cx="60" cy="40" r="15" fill="#fff" />
    </svg>
  );
}
