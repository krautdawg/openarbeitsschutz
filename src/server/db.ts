import { Kysely, PostgresDialect, type Generated, type ColumnType, type Selectable } from 'kysely';
import type { SystemTemplateKey } from '../shared/mail.ts';
import type {
  AppointmentForm, AppointmentKind, CareKind, CareModel, ElsewhereKind, EmploymentKind, FileModule, ImportKind, ImportState, InspectionResult, Insurer, IntervalBasis, MaternityResult, MeasureLevel, Occasion,
  Origin, Precision, TopicFrame, TopicKind,
} from '../shared/safety/common.ts';
import pg from 'pg';

// DATE columns stay strings ("2026-03-01"): legal dates must never shift with time zones.
pg.types.setTypeParser(1082, (v) => v);
// TIMESTAMP WITHOUT TIME ZONE (wall-clock times) stays a string too.
pg.types.setTypeParser(1114, (v) => v);
// DATE[] as string arrays.
pg.types.setTypeParser(1182 as never, (v: string) => (v === '{}' ? [] : v.slice(1, -1).split(',')));
// BIGINT (money in cents, counts) fits a JS number for every realistic amount.
pg.types.setTypeParser(20, (v) => Number(v));

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;

export type Level = 'none' | 'read' | 'write';
export type RetentionClass = 'document' | 'voucher' | 'temporary';
export type JobKind = 'full_export' | 'safety_folder';
/** Papers of the product: the module whose right opens them (GET /safety-files/:id). */
export type SafetyFilePurpose = FileModule;
export type CustomFieldType = 'text' | 'multiline' | 'number' | 'date' | 'checkbox' | 'select' | 'multiselect';
export type ConsentPurpose = 'newsletter' | 'photos' | 'phone_list' | 'other';
export type ConsentSource = 'form' | 'portal' | 'paper' | 'admin';

export interface OrganizationTable {
  id: Generated<string>;
  name: string;
  time_zone: Generated<string>;
  is_demo: Generated<boolean>;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  email: string | null;
  mail_from_name: string | null;
  mail_from_address: string | null;
  mail_reply_to: string | null;
  mail_per_minute: Generated<number>;
  mail_paused_reason: string | null;
  erase_after_months: Generated<number>;
  hostname: string | null;
  oidc_enabled: Generated<boolean>;
  oidc_issuer: string | null;
  oidc_client_id: string | null;
  oidc_client_secret_encrypted: string | null;
  oidc_label: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AppUserTable {
  id: Generated<string>;
  organization_id: string;
  email: string;
  name: string;
  password_hash: string | null;
  status: Generated<'active' | 'disabled'>;
  failed_logins: Generated<number>;
  locked_until: Date | null;
  last_login_at: Date | null;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  reset_token_hash: string | null;
  reset_expires_at: Date | null;
  password_changed_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  totp_secret_encrypted: string | null;
  totp_pending_secret_encrypted: string | null;
  totp_enabled_at: Date | null;
  totp_last_step: number | null;
  passkey_count: Generated<number>;
  overview_layout: Generated<unknown>;
  /** Chosen interface language, null = none (the request decides). */
  ui_language: Generated<'de' | 'en' | null>;
  /** The reminder to set up a second factor was put off until then (null = never). */
  mfa_remind_after: Date | null;
}

export interface WebauthnCredentialTable {
  id: Generated<string>;
  user_id: string;
  /** base64url, as the browser sends it */
  credential_id: string;
  public_key: Buffer;
  counter: Generated<number>;
  transports: string[] | null;
  device_label: string | null;
  backed_up: Generated<boolean>;
  created_at: Timestamp;
  last_used_at: Date | null;
}

/** An open WebAuthn exchange (auth/webauthn.ts); user_id null = passwordless sign-in, the user is not known yet. */
export interface WebauthnChallengeTable {
  id: Generated<string>;
  user_id: string | null;
  purpose: 'register' | 'login' | 'step_up';
  challenge: string;
  created_at: Timestamp;
  expires_at: Date;
}

export interface SessionTable {
  token_hash: string;
  user_id: string;
  created_at: Timestamp;
  last_seen_at: Timestamp;
  expires_at: Date;
  user_agent: string | null;
  mfa_at: Date | null;
  mfa_oidc: Generated<boolean>;
}

export interface TotpRecoveryCodeTable {
  id: Generated<string>;
  user_id: string;
  code_hash: string;
  used_at: Date | null;
}

export interface OidcIdentityTable {
  id: Generated<string>;
  organization_id: string;
  issuer: string;
  subject: string;
  user_id: string;
  created_at: Generated<Date>;
}

export interface AuditEventTable {
  id: Generated<number>;
  organization_id: string;
  actor_user_id: string | null;
  actor_label: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  diff: unknown;
  at: Timestamp;
  /** Whom the entry is about: the erasure empties it by this, also when its row is long gone. */
  person_id: string | null;
}

export interface NumberSequenceTable {
  organization_id: string;
  kind: string;
  year: number;
  next_value: number;
}

export interface RoleTable {
  id: Generated<string>;
  organization_id: string;
  builtin_key: string | null;
  name: string;
  permissions: Record<string, Level>;
  restricted_fields: Generated<string[]>;
  created_at: Timestamp;
}

export interface RoleGrantTable {
  id: Generated<string>;
  organization_id: string;
  user_id: string;
  role_id: string;
  created_at: Timestamp;
}

export interface ApiTokenTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  role_id: string;
  created_by: string | null;
  expires_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  created_at: Timestamp;
}

export interface PersonTable {
  id: Generated<string>;
  organization_id: string;
  kind: Generated<'natural' | 'organisation'>;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  birth_date: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: Generated<string>;
  note: string | null;
  custom: Generated<Record<string, unknown>>;
  status: Generated<'active' | 'archived'>;
  legal_hold_reason: string | null;
  anonymised_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ConsentTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  purpose: ConsentPurpose;
  label: string | null;
  source: ConsentSource;
  text_version: string | null;
  granted_at: Generated<Date>;
  withdrawn_at: Date | null;
  withdrawn_source: ConsentSource | null;
  created_by: string | null;
}

export interface ErasureLogTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  at: Generated<Date>;
}

export interface CustomFieldTable {
  id: Generated<string>;
  organization_id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  options: Generated<string[]>;
  required: Generated<boolean>;
  position: Generated<number>;
  sensitive: Generated<boolean>;
  gdpr_relevant: Generated<boolean>;
  archived_at: Date | null;
  created_at: Generated<Date>;
}

export interface FolderTable {
  id: Generated<string>;
  organization_id: string;
  parent_id: string | null;
  name: string;
  created_at: Generated<Date>;
}

export interface FileTable {
  id: Generated<string>;
  organization_id: string;
  folder_id: string | null;
  person_id: string | null;
  sha256: string;
  size_bytes: number;
  mime_type: string;
  name: string;
  purpose: Generated<'document' | 'export' | 'signature' | 'folder' | SafetyFilePurpose>;
  retention_class: Generated<RetentionClass>;
  retain_until: string | null;
  legal_hold: Generated<boolean>;
  previous_id: string | null;
  superseded_at: Date | null;
  temporary_since: Generated<Date | null>;
  uploaded_by: string | null;
  created_at: Generated<Date>;
  opens: boolean | null;
}

export interface MailTemplateTable {
  id: Generated<string>;
  organization_id: string;
  key: SystemTemplateKey | null;
  name: string;
  subject: string;
  body: string;
  category: Generated<'notice' | 'newsletter'>;
  updated_at: Generated<Date>;
}

export interface MessageTable {
  id: Generated<string>;
  organization_id: string;
  kind: Generated<'free'>;
  category: Generated<'notice' | 'newsletter'>;
  subject: string;
  body: string;
  recipient_filter: unknown;
  status: Generated<'sending' | 'sent'>;
  created_by: string | null;
  created_by_label: string;
  created_at: Timestamp;
  finished_at: Date | null;
}

export interface DeliveryTable {
  id: Generated<string>;
  organization_id: string;
  message_id: string;
  person_id: string;
  email: string;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed' | 'bounced' | 'skipped'>;
  attempts: Generated<number>;
  claimed_at: Date | null;
  next_attempt_at: Generated<Date>;
  error: string | null;
  provider_id: string | null;
  sent_at: Date | null;
  created_at: Timestamp;
}

export interface SuppressionTable {
  id: Generated<string>;
  organization_id: string;
  email_hash: string;
  reason: 'unsubscribe' | 'bounce' | 'manual';
  created_at: Timestamp;
}

export interface TaskTable {
  id: Generated<string>;
  organization_id: string;
  title: string;
  note: string | null;
  due_on: string | null;
  assignee_user_id: string | null;
  person_id: string | null;
  done_at: Date | null;
  done_by: string | null;
  created_by: string;
  created_at: Generated<Date>;
}

export interface SavedViewTable {
  id: Generated<string>;
  organization_id: string;
  owner_id: string;
  name: string;
  params: string;
  shared_role_id: string | null;
  created_at: Generated<Date>;
}

export interface JobTable {
  id: Generated<string>;
  organization_id: string;
  kind: JobKind;
  status: Generated<'queued' | 'running' | 'done' | 'failed'>;
  progress: Generated<number>;
  detail: string | null;
  error: string | null;
  params: Generated<unknown>;
  result: unknown;
  result_file_id: string | null;
  attempts: Generated<number>;
  created_by: string | null;
  created_at: Generated<Date>;
  claimed_at: Date | null;
  finished_at: Date | null;
}

export interface WebhookTable {
  id: Generated<string>;
  organization_id: string;
  url: string;
  secret_encrypted: string;
  topics: string[];
  active: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface WebhookDeliveryTable {
  id: Generated<string>;
  organization_id: string;
  webhook_id: string;
  event: string;
  entity_type: string;
  entity_id: string | null;
  occurred_at: Date;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed'>;
  attempts: Generated<number>;
  next_attempt_at: Generated<Date>;
  claimed_at: Date | null;
  response_status: number | null;
  error: string | null;
  sent_at: Date | null;
}

export interface IdempotencyKeyTable {
  organization_id: string;
  actor: string;
  key: string;
  route: string;
  request_hash: string;
  grants_hash: string | null;
  status_code: number | null;
  response: string | null;
  content_type: string | null;
  created_at: Generated<Date>;
}

export interface InstanceSettingTable {
  key: string;
  value: string;
  updated_at: Generated<Date>;
}

export interface OperatorEventTable {
  id: Generated<string>;
  at: Generated<Date>;
  action: 'tenant.exported' | 'tenant.purged';
  organization_id: string;
  hostname: string | null;
  detail: unknown;
}

// ---------- OpenArbeitsschutz (migrations 1000 to 1002) ----------

/** A nullable column that may be left out on insert. */
type Opt<T> = Generated<T | null>;
interface OwnRow {
  id: Generated<string>;
  organization_id: string;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SafetyProfileTable {
  organization_id: string;
  insurer: Generated<Insurer>;
  insurer_name: Opt<string>;
  /** numeric: pg returns text */
  staff_weighted: ColumnType<string | null, number | null | undefined, number | null>;
  staff_present: Opt<number>;
  works_council: Opt<boolean>;
  care_model: Opt<CareModel>;
  care_file_id: Opt<string>;
  keep_months: Generated<number>;
  digest_user_id: Opt<string>;
  digest_deputy_id: Opt<string>;
  agents_enabled_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DigestSentTable {
  organization_id: string;
  user_id: string;
  week_of: string;
}

export interface CareEventTable extends OwnRow {
  kind: CareKind;
  held_on: string;
  provided_by: string;
  file_id: Opt<string>;
}

export interface AppointmentTable extends OwnRow {
  kind: AppointmentKind;
  person_id: Opt<string>;
  external_name: Opt<string>;
  starts_on: string;
  ends_on: Opt<string>;
  form: AppointmentForm;
  scope: Opt<string>;
  file_id: Opt<string>;
}

export interface ElsewhereEntryTable {
  organization_id: string;
  kind: ElsewhereKind;
  place: string;
  updated_at: Timestamp;
}

export interface ActivityTable extends OwnRow {
  name: string;
  maternity_result: Opt<MaternityResult>;
  maternity_checked_on: Opt<string>;
  ended_on: Opt<string>;
}

export interface TopicTable extends OwnRow {
  kind: TopicKind;
  name: string;
  frame: Generated<TopicFrame>;
  applies_to_all: Generated<boolean>;
  needs_signature: Generated<boolean>;
  ended_on: Opt<string>;
}

export interface ActivityTopicTable {
  organization_id: string;
  activity_id: string;
  topic_id: string;
}

export interface EmploymentTable {
  person_id: string;
  organization_id: string;
  kind: Generated<EmploymentKind>;
  starts_on: Opt<string>;
  ends_on: Opt<string>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface PersonActivityTable {
  organization_id: string;
  person_id: string;
  activity_id: string;
}

export interface PersonTopicTable {
  organization_id: string;
  person_id: string;
  topic_id: string;
  undated: Generated<boolean>;
}

export interface InstructionTable extends OwnRow {
  kind: TopicKind;
  occasion: Opt<Occasion>;
  planned_for: Opt<string>;
  held_on: Opt<string>;
  held_precision: Generated<Precision>;
  conducted_by: Opt<string>;
  content: Opt<string>;
  oral: Generated<boolean>;
  sheet_file_id: Opt<string>;
  via_agent: Generated<boolean>;
}

export interface InstructionTopicTable {
  organization_id: string;
  instruction_id: string;
  topic_id: string;
}

export interface InstructionParticipantTable {
  organization_id: string;
  instruction_id: string;
  person_id: string;
  present: Opt<boolean>;
  signed: Generated<boolean>;
}

export interface EquipmentTable extends OwnRow {
  number: Opt<string>;
  name: string;
  location: Opt<string>;
  pieces: Generated<number>;
  supervised: Generated<boolean>;
  annex3: Generated<boolean>;
  retired_on: Opt<string>;
}

export interface InspectionPlanTable extends OwnRow {
  equipment_id: string;
  name: string;
  needs_signature: Generated<boolean>;
  first_due_on: Opt<string>;
  ended_on: Opt<string>;
}

export interface InspectionTable extends OwnRow {
  plan_id: string;
  done_on: string;
  done_precision: Generated<Precision>;
  scope: Opt<string>;
  result: InspectionResult;
  defect: Opt<string>;
  defect_closed_on: Opt<string>;
  defect_closed_note: Opt<string>;
  inspector_name: Opt<string>;
  next_due_on: Opt<string>;
  file_id: Opt<string>;
  signed: Generated<boolean>;
}

/** Topic, plan, or neither: the support with the assessment. Rows are added, never changed. */
export interface IntervalRuleTable {
  id: Generated<string>;
  organization_id: string;
  topic_id: Opt<string>;
  plan_id: Opt<string>;
  valid_from: string;
  months: Opt<number>;
  once: Generated<boolean>;
  basis: IntervalBasis;
  source_label: Opt<string>;
  source_url: Opt<string>;
  read_on: Opt<string>;
  catalogue_id: Opt<string>;
  reason: Opt<string>;
  created_by: Opt<string>;
  created_at: Generated<Date>;
}

export interface ImportRunTable extends OwnRow {
  kind: ImportKind;
  state: Generated<ImportState>;
  file_name: string;
  sha256: string;
  header: string[];
  /** JSON text on write */
  mapping: ColumnType<unknown, string | undefined, string>;
  created: ColumnType<unknown, string | undefined, string>;
  created_by: Opt<string>;
  committed_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
}

export interface ImportRowTable {
  organization_id: string;
  run_id: string;
  row_no: number;
  raw: Opt<(string | null)[]>;
  skip: Generated<boolean>;
}

export interface AssessmentTable extends OwnRow {
  title: string;
  review_on: Opt<string>;
  closed_on: Opt<string>;
  delete_after: Opt<string>;
}

export interface AssessmentActivityTable {
  organization_id: string;
  assessment_id: string;
  activity_id: string;
}

export interface VersionActivityTable {
  organization_id: string;
  version_id: string;
  activity_id: string;
}

export interface AssessmentVersionTable extends OwnRow {
  assessment_id: string;
  number: number;
  origin: Origin;
  tool: Opt<string>;
  file_id: Opt<string>;
  assessed_on: Opt<string>;
  assessed_by: Opt<string>;
  reason: Opt<string>;
  released_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  released_by_label: Opt<string>;
  frozen_file_id: Opt<string>;
  frozen_sha256: Opt<string>;
}

export interface HazardTable {
  id: Generated<string>;
  organization_id: string;
  version_id: string;
  key: Generated<string>;
  position: number;
  source: number;
  description: string;
  needs_action: boolean;
}

export interface MeasureTable extends OwnRow {
  assessment_id: Opt<string>;
  hazard_key: Opt<string>;
  replaces_id: Opt<string>;
  text: string;
  level: Opt<MeasureLevel>;
  responsible_person_id: Opt<string>;
  responsible_name: Opt<string>;
  due_on: string;
  done_on: Opt<string>;
  done_file_id: Opt<string>;
  checked_on: Opt<string>;
  checked_by: Opt<string>;
  effective: Opt<boolean>;
  check_note: Opt<string>;
}

export interface Database {
  organization: OrganizationTable;
  app_user: AppUserTable;
  session: SessionTable;
  totp_recovery_code: TotpRecoveryCodeTable;
  webauthn_credential: WebauthnCredentialTable;
  webauthn_challenge: WebauthnChallengeTable;
  oidc_identity: OidcIdentityTable;
  audit_event: AuditEventTable;
  number_sequence: NumberSequenceTable;
  role: RoleTable;
  role_grant: RoleGrantTable;
  api_token: ApiTokenTable;
  person: PersonTable;
  consent: ConsentTable;
  erasure_log: ErasureLogTable;
  custom_field: CustomFieldTable;
  folder: FolderTable;
  file: FileTable;
  mail_template: MailTemplateTable;
  message: MessageTable;
  delivery: DeliveryTable;
  suppression: SuppressionTable;
  task: TaskTable;
  saved_view: SavedViewTable;
  job: JobTable;
  webhook: WebhookTable;
  webhook_delivery: WebhookDeliveryTable;
  idempotency_key: IdempotencyKeyTable;
  instance_setting: InstanceSettingTable;
  operator_event: OperatorEventTable;
  safety_profile: SafetyProfileTable;
  digest_sent: DigestSentTable;
  care_event: CareEventTable;
  appointment: AppointmentTable;
  elsewhere_entry: ElsewhereEntryTable;
  activity: ActivityTable;
  topic: TopicTable;
  activity_topic: ActivityTopicTable;
  employment: EmploymentTable;
  person_activity: PersonActivityTable;
  person_topic: PersonTopicTable;
  instruction: InstructionTable;
  instruction_topic: InstructionTopicTable;
  instruction_participant: InstructionParticipantTable;
  equipment: EquipmentTable;
  inspection_plan: InspectionPlanTable;
  inspection: InspectionTable;
  interval_rule: IntervalRuleTable;
  import_run: ImportRunTable;
  import_row: ImportRowTable;
  assessment: AssessmentTable;
  assessment_activity: AssessmentActivityTable;
  assessment_version: AssessmentVersionTable;
  version_activity: VersionActivityTable;
  hazard: HazardTable;
  measure: MeasureTable;
}

export type AppUser = Selectable<AppUserTable>;

export function createDb(connectionString: string) {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 10 }) }),
  });
}

export type Db = Kysely<Database>;
