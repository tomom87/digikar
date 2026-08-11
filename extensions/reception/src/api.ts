/**
 * Supabase Edge Functions API ラッパー（dr-extension用）
 */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

const ACTION_TO_FUNCTION: Record<string, string> = {
  verifyStaffPassword: 'verify-staff-password',
  searchPatients: 'search-patients',
  upsertReservations: 'upsert-reservations',
  bulkUpsertDigikarPatients: 'bulk-upsert-digikar-patients',
  listOnlineAppointments: 'list-online-appointments',
  linkUserToDigikar: 'link-user-to-digikar',
  capturePayment: 'capture-payment',
  hideAppointment: 'hide-appointment',
  dispatchPrescription: 'dispatch-prescription',
};

export async function callApi(
  action: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const functionName = ACTION_TO_FUNCTION[action];
  if (!functionName) throw new Error(`Unknown action: ${action}`);

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Supabase環境変数が未設定です (.env を確認してください)');
  }

  const body = Object.fromEntries(
    Object.entries(payload).filter(([key]) => key !== 'action'),
  );

  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    // fetchそのものが投げた（ネット断・CORS・拡張権限不足など）
    throw new Error(
      `Supabase Edge Function への通信に失敗しました (${functionName}): ${
        e instanceof Error ? e.message : String(e)
      }`,
    );
  }

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      /* 非JSONレスポンス（HTMLエラーページ等） */
    }
  }

  if (!res.ok) {
    const msg =
      (json && typeof json.error === 'string' && json.error) ||
      `HTTP ${res.status} ${res.statusText}`;
    throw new Error(`${functionName}: ${msg}`);
  }

  return (json ?? {}) as Record<string, unknown>;
}
