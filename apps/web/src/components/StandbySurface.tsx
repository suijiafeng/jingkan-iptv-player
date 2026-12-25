import type { ReactNode } from 'react';
import mark from '../assets/mark.svg';
import './standby.css';

interface StandbySurfaceProps {
  title?: string;
  children: ReactNode;
}

/** Share a calm centered mark between the full-page welcome and the empty player. */
export function StandbySurface({ title, children }: StandbySurfaceProps) {
  return (
    <section className={`standby ${title ? 'welcome' : 'player-standby'}`}>
      <div className="standby-content">
        <img className="standby-mark" src={mark} alt="" width="76" height="76" />
        {title && <h1>{title}</h1>}
        {children}
      </div>
    </section>
  );
}
