import type { Language } from '@pcaa/shared';
import { chooseLanguage } from '../resume/resume.ts';
import { currentLanguage, names, tips } from '../strings.ts';
import { TaiwanFlag, UnionFlag } from './Flags.tsx';
import './language-switch.css';

const CHOICES: readonly { code: Language; testId: string; Flag: () => React.ReactNode }[] = [
  { code: 'en-GB', testId: 'language-en', Flag: UnionFlag },
  { code: 'zh-Hant-TW', testId: 'language-zh', Flag: TaiwanFlag },
];

export function LanguageSwitch() {
  const chosen = currentLanguage();
  return (
    <div className="language-switch" role="group" aria-label={tips.language.group}>
      {CHOICES.map(({ code, testId, Flag }) => (
        <button
          key={code}
          type="button"
          className="language-choice"
          data-testid={testId}
          aria-pressed={code === chosen}
          title={tips.language.choose[code]}
          onClick={() => {
            chooseLanguage(code);
          }}
        >
          <Flag />
          <span lang={code}>{names.languages[code]}</span>
        </button>
      ))}
    </div>
  );
}
