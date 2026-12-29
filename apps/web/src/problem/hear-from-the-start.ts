import { IS_STATIC_MODE } from '../api/mode.ts';
import { appLog } from './log-lines.ts';

if (!IS_STATIC_MODE) appLog.followConsole();
