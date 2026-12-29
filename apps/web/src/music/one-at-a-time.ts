type Stop = () => void;

let listening: Stop | null = null;
const others = new Set<Stop>();

export function listenStarts(stop: Stop): void {
  if (listening !== null && listening !== stop) {
    console.info('dewidebug listen stopped: another version starts');
    listening();
  }
  listening = stop;
  for (const pause of others) pause();
}

export function listenGone(stop: Stop): void {
  if (listening === stop) listening = null;
}

export function stopListening(why: string): void {
  if (listening === null) return;
  console.info('dewidebug listen stopped', { why });
  const stop = listening;
  listening = null;
  stop();
}

export function whenListeningStarts(pause: Stop): () => void {
  others.add(pause);
  return () => {
    others.delete(pause);
  };
}
