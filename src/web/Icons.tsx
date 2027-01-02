import type { SVGProps } from 'react';

/**
 * Daydiff's app mark: a sunrise over a timeline, on its black tile. Drawn from
 * docs/assets/logo-mark.svg. Every other UI icon comes from lucide-react.
 */
export function LogoMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 1254 1254" fill="none" aria-hidden="true" focusable="false" {...props}>
      <rect width="1254" height="1254" rx="211" fill="#000" />
      {/* A hairline so the black tile still reads on the black dark theme. */}
      <rect x="24" y="24" width="1206" height="1206" rx="190" stroke="#fff" strokeOpacity="0.16" strokeWidth="48" />
      <path fill="#FDD402" d="M598 228h59v116h-59ZM343 313H403V356H455V420H390V374H343Z M910 313H852V356H801V420H864V374H910ZM253 546h75v49h-75ZM925 546h77v49h-77Z" />
      <path fill="#FC5800" d="M283 755h253v37h-253ZM585 755h207v37h-207ZM842 755h130v37h-130ZM376 831h77v38h-77ZM508 831h228v38h-228ZM792 831h86v38h-86Z" />
      <path fill="#FC9F02" d="M343 720V648H363V594H375V539H416V485H466V435H546V401H710V435H790V485H841V539H877V594H891V648H910V720Z" />
      <path fill="#FDB301" d="M466 435h324v42h-324Z" />
      <path fill="#FDD403" d="M546 401h164v76h-164Z" />
      <path fill="#FDC402" d="M466 477h324v62h-324Z" />
      <path fill="#FFDC02" d="M545 477h165v62h-165Z" />
      <path fill="#FCA101" d="M599 477h59v117h-59Z" />
      <path fill="#FD6300" d="M411 594h53v54h-53Z" />
      <path fill="#FC7700" d="M464 539h43v55h-43Z" />
      <path fill="#FD6300" d="M507 594h38v54h-38Z" />
      <path fill="#FC7700" d="M545 539h54v55h-54Z" />
      <path fill="#FD6300" d="M599 594h59v54h-59Z" />
      <path fill="#FC7700" d="M658 539h52v55h-52Z" />
      <path fill="#FD6300" d="M710 594h35v54h-35Z" />
      <path fill="#FC7700" d="M745 539h47v55h-47Z" />
      <path fill="#FD6300" d="M792 594h53v54h-53Z" />
      <path fill="#FC5400" d="M343 648h567v72h-567Z" />
      <path fill="#FF8501" d="M411 648h53v72h-53ZM507 648h38v72h-38ZM599 648h59v72h-59ZM710 648h35v72h-35ZM792 648h53v72h-53Z" />
    </svg>
  );
}
