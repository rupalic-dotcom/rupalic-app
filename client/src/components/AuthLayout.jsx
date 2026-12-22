import React, { useState } from 'react';

// Centralized replaceable campus photograph asset reference
const CAMPUS_PHOTO_SRC = '/campus.webp';

export default function AuthLayout({ children }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <section className="auth-card">
      <div className="auth-card__media" aria-hidden="true">
        {!imgFailed && (
          <img
            className="auth-card__photo"
            src={CAMPUS_PHOTO_SRC}
            alt="DES Pune University Mukunddas Lohia Academic Complex"
            onError={() => setImgFailed(true)}
          />
        )}
        <div className="auth-card__overlay">
          <span className="auth-card__accent" />
          <p className="auth-card__caption">In Pursuit of Knowledge</p>
        </div>
      </div>

      <div className="auth-card__body">{children}</div>
    </section>
  );
}
