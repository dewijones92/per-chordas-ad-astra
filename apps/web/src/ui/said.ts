export interface Said {
  readonly text: string;
}

export function said(say: () => string): Said {
  return {
    get text() {
      return say();
    },
  };
}
