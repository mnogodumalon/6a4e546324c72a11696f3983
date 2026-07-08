// AUTOMATICALLY GENERATED TYPES - DO NOT EDIT

export type LookupValue = { key: string; label: string };
export type GeoLocation = { lat: number; long: number; info?: string };

export type AttachmentType = 'file' | 'note' | 'url' | 'json';
export interface Attachment {
  id: string;
  type: AttachmentType;
  label: string | null;
  value: string | null;
  active: boolean;
  createdat?: string | null;
  updatedat?: string | null;
}

export interface AttachmentInput {
  type: AttachmentType;
  label?: string;
  value: string;
  active?: boolean;
}

export interface Trainer {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    vorname?: string;
    nachname?: string;
    email?: string;
    telefon?: string;
    qualifikationen?: string;
  };
}

export interface Kursplan {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    kursname?: string;
    wochentag?: LookupValue;
    startzeit?: string;
    endzeit?: string;
    raum?: string;
    max_teilnehmer?: number;
    trainer?: string; // applookup -> URL zu 'Trainer' Record
    status?: LookupValue;
    hinweise?: string;
  };
}

export const APP_IDS = {
  TRAINER: '6a4e544931b3d9370d6867ea',
  KURSPLAN: '6a4e544eebe06019f4897678',
} as const;


export const LOOKUP_OPTIONS: Record<string, Record<string, {key: string, label: string}[]>> = {
  'kursplan': {
    wochentag: [{ key: "mittwoch", label: "Mittwoch" }, { key: "donnerstag", label: "Donnerstag" }, { key: "freitag", label: "Freitag" }, { key: "samstag", label: "Samstag" }, { key: "sonntag", label: "Sonntag" }, { key: "montag", label: "Montag" }, { key: "dienstag", label: "Dienstag" }],
    status: [{ key: "aktiv", label: "Aktiv" }, { key: "abgesagt", label: "Abgesagt" }, { key: "ausgefallen", label: "Ausgefallen" }],
  },
};

export const FIELD_TYPES: Record<string, Record<string, string>> = {
  'trainer': {
    'vorname': 'string/text',
    'nachname': 'string/text',
    'email': 'string/email',
    'telefon': 'string/tel',
    'qualifikationen': 'string/textarea',
  },
  'kursplan': {
    'kursname': 'string/text',
    'wochentag': 'lookup/select',
    'startzeit': 'string/text',
    'endzeit': 'string/text',
    'raum': 'string/text',
    'max_teilnehmer': 'number',
    'trainer': 'applookup/select',
    'status': 'lookup/radio',
    'hinweise': 'string/textarea',
  },
};

export const HUB_TOPOLOGY: Record<string, { field: string; entity: string }[]> = {
};

type StripLookup<T> = {
  [K in keyof T]: T[K] extends LookupValue | undefined ? string | LookupValue | undefined
    : T[K] extends LookupValue[] | undefined ? string[] | LookupValue[] | undefined
    : T[K];
};

// Helper Types for creating new records (lookup fields as plain strings for API)
export type CreateTrainer = StripLookup<Trainer['fields']>;
export type CreateKursplan = StripLookup<Kursplan['fields']>;