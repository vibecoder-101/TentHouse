import { useBusiness } from '../business';
export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  const {profile} = useBusiness();
  return (
    <span className="flex items-center gap-2.5 select-none">
      {profile.logo ? <img src={profile.logo} alt="" className="size-11 object-contain"/> : <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke={dark ? '#efc581' : '#a36d2f'} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M24 3v5Q16 17 3 19h42Q32 17 24 8M12 19q9-5 12-11 3 6 12 11M6 19v22h6V25m24 0v16h6V19M3 41h42"/>
        <path d="M6 19q3 12 11 5 7 8 14 0 8 7 11-5M6 36q6-3 9-10m27 10q-6-3-9-10M24 28v5"/>
        <circle cx="24" cy="35" r="1.5"/>
      </svg>}
      <span className={dark ? 'text-white' : 'text-[#173e34]'}>
        <span className="block max-w-[180px] break-words tracking-tight font-semibold leading-none" style={{fontFamily:'var(--display)',fontSize:compact ? 21 : 24}}>{profile.name}</span>
        <span className="block text-[9px] font-semibold tracking-[.23em] uppercase mt-1">{profile.tagline}</span>
      </span>
    </span>
  );
}
