import type { SVGProps } from 'react';

/**
 * Daydiff's app mark: a sunrise over a timeline, on its black tile. Drawn from
 * docs/assets/logo-mark.svg. Every other UI icon comes from lucide-react.
 */
export function LogoMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 1024 1024" fill="none" aria-hidden="true" focusable="false" {...props}>
      <rect width="1024" height="1024" rx="172" fill="#000" />
      {/* A hairline so the black tile still reads on the black dark theme. */}
      <rect x="20" y="20" width="984" height="984" rx="155" stroke="#fff" strokeOpacity="0.16" strokeWidth="40" />
      <path fill="#FDD402" d="M484 211H540V320H484ZM245 291H301V331H350V391H289V348H245Z M778 291H723V331H675V391H734V348H778ZM160 510H230V556H160ZM792 510H864V556H792Z" />
      <path fill="#FC5800" d="M188 706H426V741H188ZM472 706H667V741H472ZM714 706H836V741H714ZM276 778H348V813H276ZM400 778H614V813H400ZM667 778H747V813H667Z" />
      <path fill="#FC9F02" d="M245 673V606H263V555H275V503H313V452H360V405H435V373H590V405H665V452H713V503H747V555H760V606H778V673Z" />
      <path fill="#FDB301" d="M360 405H665V445H360Z" />
      <path fill="#FDD403" d="M435 373H590V445H435Z" />
      <path fill="#FDC402" d="M360 445H665V503H360Z" />
      <path fill="#FFDC02" d="M434 445H590V503H434Z" />
      <path fill="#FCA101" d="M485 445H541V555H485Z" />
      <path fill="#FD6300" d="M309 555H358V606H309Z" />
      <path fill="#FC7700" d="M358 503H399V555H358Z" />
      <path fill="#FD6300" d="M399 555H434V606H399Z" />
      <path fill="#FC7700" d="M434 503H485V555H434Z" />
      <path fill="#FD6300" d="M485 555H541V606H485Z" />
      <path fill="#FC7700" d="M541 503H590V555H541Z" />
      <path fill="#FD6300" d="M590 555H622V606H590Z" />
      <path fill="#FC7700" d="M622 503H667V555H622Z" />
      <path fill="#FD6300" d="M667 555H716V606H667Z" />
      <path fill="#FC5400" d="M245 606H778V673H245Z" />
      <path fill="#FF8501" d="M309 606H358V673H309ZM399 606H434V673H399ZM485 606H541V673H485ZM590 606H622V673H590ZM667 606H716V673H667Z" />
    </svg>
  );
}
