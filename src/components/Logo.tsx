import { useBusiness } from '../business';

export function Logo({ dark = false, compact = false, children }: { dark?: boolean; compact?: boolean; children?: React.ReactNode }) {
  const {profile} = useBusiness();
  return (
    <span className={'brand' + (dark ? ' brand-dark' : '')} style={compact ? {fontSize: 20} : undefined}>
      <span className="brand-mark">
        {children}
        {profile.logo ? <img src={profile.logo} alt=""/> : <svg viewBox="4 1 88 90" aria-hidden="true">
          <g className="structure">
            <path className="m-base" d="M10 82h76a3.5 3.5 0 0 1 0 7H10a3.5 3.5 0 0 1 0-7Z"/>
            <path className="m-post" d="M17 46h8v37h-8z"/>
            <path className="m-post" d="M71 46h8v37h-8z"/>
            <path className="m-canopy" d="M48 14C45 25 29 34 8 37.6 6.8 37.8 6 38.7 6 40v2a10.5 9 0 0 0 21 0 10.5 9 0 0 0 21 0 10.5 9 0 0 0 21 0 10.5 9 0 0 0 21 0v-2c0-1.3-.8-2.2-2-2.4C67 34 51 25 48 14Z"/>
          </g>
          <g className="accent">
            <path className="m-drape" d="M29 55h17c-1 11-7 18-17 21Z"/>
            <path className="m-drape" d="M67 55H50c1 11 7 18 17 21Z"/>
            <circle className="m-finial" cx="48" cy="6.5" r="4.5"/>
          </g>
        </svg>}
      </span>
      <span className="brand-words">
        <span className="brand-text">
          <span className="brand-name">{profile.name}</span>
          <span className="brand-tag">{profile.tagline}</span>
        </span>
      </span>
    </span>
  );
}
