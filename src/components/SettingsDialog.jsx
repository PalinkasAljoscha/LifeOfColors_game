import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { palette } from '../theme.js'
import { NOTEBOOK_MODES, notebookMode, setNotebookMode, storageConsent, CONSENT_GRANTED } from '../engine/progress.js'
import { useProgress } from '../hooks/useProgress.js'

// Settings pop-up of the homepage (the gear next to history and info). For now one setting: the
// notebook outside the training castle (engine/progress.js NOTEBOOK_MODES; read by GameScreen
// when a puzzle opens). Saved with the progress only when the player allows saving; otherwise
// kept for this visit (a line says so). Closes on the button, a tap outside, or Escape.
const MODE_TEXT = {
  observations: ['settings.nbObservations', 'settings.nbObservationsHint'],
  rules: ['settings.nbRules', 'settings.nbRulesHint'],
  off: ['settings.nbOff', 'settings.nbOffHint'],
}

export default function SettingsDialog({ onClose }) {
  const { t } = useTranslation()
  useProgress()   // re-render when the setting changes
  const current = notebookMode()

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-5" role="dialog" aria-modal="true"
         aria-labelledby="settings-title" onClick={onClose}>
      <div className="pop-in w-full max-w-sm max-h-[85dvh] flex flex-col rounded-3xl bg-game-header border-2 border-white/15 p-6 shadow-2xl"
           onClick={(e) => e.stopPropagation()}>
        <h2 id="settings-title" className="text-2xl font-black text-game-score mb-4">{t('settings.title')}</h2>
        <div className="flex-1 min-h-0 overflow-y-auto">
          <fieldset>
            <legend className="text-lg font-black mb-2">
              <span aria-hidden="true">📓 </span>{t('settings.notebook')}
            </legend>
            <div className="flex flex-col gap-2" role="radiogroup">
              {NOTEBOOK_MODES.map((mode) => {
                const [label, hint] = MODE_TEXT[mode]
                const on = current === mode
                return (
                  <button key={mode} role="radio" aria-checked={on} onClick={() => setNotebookMode(mode)}
                          className="w-full flex items-start gap-3 rounded-2xl border-2 px-3 py-2 text-left active:scale-[0.98] transition-transform"
                          style={{ borderColor: on ? palette.scoreYellow : palette.divider, background: on ? palette.panel : 'transparent' }}>
                    {/* the radio dot */}
                    <span className="mt-1 w-4 h-4 shrink-0 rounded-full border-2 flex items-center justify-center"
                          style={{ borderColor: on ? palette.scoreYellow : palette.hintGray }} aria-hidden="true">
                      {on && <span className="w-2 h-2 rounded-full" style={{ background: palette.scoreYellow }} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-black leading-tight">{t(label)}</span>
                      <span className="block text-xs font-sans font-semibold text-game-silver">{t(hint)}</span>
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-xs font-sans font-semibold text-game-hint">{t('settings.trainingNote')}</p>
          </fieldset>
          {storageConsent() !== CONSENT_GRANTED && (
            <p className="mt-4 text-xs font-sans font-semibold text-game-hint">{t('settings.notSaved')}</p>
          )}
        </div>
        <button onClick={onClose} autoFocus
                className="mt-5 w-full h-12 shrink-0 rounded-2xl bg-game-btn hover:bg-game-btn-hover active:scale-95 transition-transform text-lg font-black">
          {t('settings.close')}
        </button>
      </div>
    </div>
  )
}

// Gear (settings): a toothed ring around a hole, in the current text color.
export function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="7.2" strokeWidth="3.6" strokeDasharray="2.83 2.83" />
      <circle cx="12" cy="12" r="5.6" strokeWidth="2.4" />
      <circle cx="12" cy="12" r="2" strokeWidth="2.2" />
    </svg>
  )
}
