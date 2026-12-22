import React from 'react';
import { IconCheck } from './Icons.jsx';

export default function ApplicationStepper({ steps, currentStep, completedSteps, onStepClick }) {
  const total = steps.length;
  const pct = Math.round(((currentStep + 1) / total) * 100);

  return (
    <>
      {/* Desktop vertical sticky sidebar */}
      <aside className="wizard-sidebar" aria-label="Application steps">
        <h2 className="wizard-sidebar__title">Application steps</h2>
        <ol className="stepper-list">
          {steps.map((label, i) => {
            const isCurrent = i === currentStep;
            const isDone = !isCurrent && completedSteps[i];
            const stateClass = isCurrent
              ? ' stepper-btn--current'
              : isDone
                ? ' stepper-btn--done'
                : '';

            return (
              <li className="stepper-item" key={label}>
                <button
                  type="button"
                  className={`stepper-btn${stateClass}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => onStepClick(i)}
                >
                  <span className="stepper-circle" aria-hidden="true">
                    {isDone ? <IconCheck size={14} /> : i + 1}
                  </span>
                  <span>
                    {label}
                    {isDone && <span className="sr-only"> (completed)</span>}
                    {isCurrent && <span className="sr-only"> (current step)</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>

      {/* Mobile compact progress indicator + accessible step selector */}
      <div className="mobile-stepper" aria-label="Application progress">
        <div className="mobile-stepper__top">
          <span>
            Step {currentStep + 1} of {total}: {steps[currentStep]}
          </span>
          <span className="muted text-sm">{pct}%</span>
        </div>
        <div
          className="mobile-stepper__bar"
          role="progressbar"
          aria-valuenow={currentStep + 1}
          aria-valuemin={1}
          aria-valuemax={total}
        >
          <div className="mobile-stepper__fill" style={{ width: `${pct}%` }} />
        </div>
        <label className="sr-only" htmlFor="mobile-step-select">
          Jump to application step
        </label>
        <select
          id="mobile-step-select"
          className="select"
          value={currentStep}
          onChange={(e) => onStepClick(Number(e.target.value))}
        >
          {steps.map((label, i) => (
            <option key={label} value={i}>
              {i + 1}. {label}
              {completedSteps[i] && i !== currentStep ? ' ✓' : ''}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
