import { useState } from 'react';
import { Bluetooth, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

type DualCheckInProps = {
  sessionId: string;
  studentId: string;
  onSuccess: () => void;
};

export default function DualCheckIn({ sessionId, studentId, onSuccess }: DualCheckInProps) {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleBluetoothCheckIn = async () => {
    setConnecting(true);
    setError(null);

    try {
      const nav = navigator as any;
      if (!nav.bluetooth) {
        throw new Error('Web Bluetooth is not supported on this browser or device.');
      }

      // Filter to make the lecturer's beacon stand out prominently in the student's browser popup
      const device = await nav.bluetooth.requestDevice({
        filters: [{ namePrefix: 'LizAI' }, { namePrefix: 'Classroom' }, { namePrefix: 'Lecturer' }],
        optionalServices: ['battery_service'],
      });

      console.log('Connected to lecturer Bluetooth beacon:', device.name);

      const nowIso = new Date().toISOString();

      // Check current attendance status in real time
      const { data: existingCheckin } = await supabase
        .from('checkins')
        .select('id, status')
        .eq('session_id', sessionId)
        .eq('person_id', studentId)
        .maybeSingle();

      if (!existingCheckin) {
        // First time: Check-in
        const { error: insertError } = await supabase.from('checkins').insert({
          session_id: sessionId,
          person_id: studentId,
          scanned_at: nowIso,
          status: 'checked_in',
          checkin_method: 'bluetooth',
        });

        if (insertError) throw insertError;
      } else if (existingCheckin.status === 'checked_in') {
        // Second time: Check-out
        const { error: updateError } = await supabase
          .from('checkins')
          .update({
            checked_out_at: nowIso,
            status: 'present',
            checkin_method: 'bluetooth',
          })
          .eq('id', existingCheckin.id);

        if (updateError) throw updateError;
      }

      onSuccess();
    } catch (err: any) {
      console.error('Bluetooth connection error:', err);
      if (err.name !== 'NotFoundError') {
        setError(err.message || 'Bluetooth connection failed. Please try again.');
      }
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="w-full flex flex-col items-center">
      <button
        onClick={handleBluetoothCheckIn}
        disabled={connecting}
        className="w-full py-4 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-3 shadow-lg shadow-blue-600/30 transition disabled:opacity-50"
      >
        {connecting ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Connecting to Lecturer Bluetooth...</span>
          </>
        ) : (
          <>
            <Bluetooth className="w-5 h-5 animate-pulse text-cyan-200" />
            <span>Connect via Bluetooth Beacon</span>
          </>
        )}
      </button>
      {error && <p className="text-xs text-red-400 mt-2 text-center">{error}</p>}
    </div>
  );
}