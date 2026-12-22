import React from 'react';

interface LogoProps {
  compact?: boolean;
  dark?: boolean;
}

export const Logo: React.FC<LogoProps> = ({ compact = false, dark = false }) => {
  const strokeColor = dark ? '#FFFFFF' : '#14243A';
  const textColor = dark ? 'text-white' : 'text-[#14243A]';
  const subColor = dark ? 'text-slate-300' : 'text-[#4A5568]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      {/* Minimalist architectural pavilion/tent line-art icon */}
      <svg
        width="36"
        height="36"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <path
          d="M18 5L4 16H32L18 5Z"
          stroke={strokeColor}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M8 16V29M28 16V29"
          stroke={strokeColor}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M5 29H31"
          stroke={strokeColor}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M13 29V22.5C13 20.0147 15.2386 18 18 18C20.7614 18 23 20.0147 23 22.5V29"
          stroke={strokeColor}
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M18 5V2.5"
          stroke={strokeColor}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex flex-col leading-none">
        <span className={`font-bold tracking-tight ${compact ? 'text-[17px]' : 'text-[20px]'} ${textColor}`}>
          Mandap &amp; More
        </span>
        <span className={`text-[9.5px] font-semibold tracking-[0.16em] uppercase mt-1 ${subColor}`}>
          Tent House &amp; Events
        </span>
      </div>
    </div>
  );
};
