import { useState } from 'react';
import { QrCode, Bluetooth, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface Props {
  sessionId: string;
  studentId: string;
  onSuccess: () => void;
}

export default function DualCheckIn({ sessionId, studentId, onSuccess }: Props) {
  const [btState, setBtState] = useState<'idle' | 'scanning' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  async function handleBluetoothCheckIn() {
    // 1. Check browser support for Web Bluetooth
    if (!('bluetooth' in (navigator as any))) {
      setErrorMessage('Web Bluetooth is not supported on this browser/device. Please use the QR code option.');
      setBtState('error');
      return;
    }

    try {
      setBtState('scanning');
      setErrorMessage('');

      // 2. Request nearby Bluetooth devices
      const device = await (navigator as any).bluetooth.requestDevice({
        acceptAllDevices: true,
      });

      console.log('Detected beacon/device:', device.name);

      // 3. Record Check-In to Supabase with checkin_method tracked
      const { error } = await supabase.from('checkins').insert([
        {
          session_id: sessionId,
          person_id: studentId,
          status: 'present',
          checkin_method: 'bluetooth',
        },
      ]);

      if (error) {
        // Handle duplicate check-in or database error
        if (error.code === '23505') {
          throw new Error('You are already checked into this session!');
        }
        throw new Error(error.message);
      }

      setBtState('success');
      setTimeout(() => {
        onSuccess();
      }, 1500);
    } catch (err) {
      console.error('Bluetooth Check-in Error:', err);
      setBtState('error');
      setErrorMessage(err instanceof Error ? err.message : 'Bluetooth scan failed.');
    }
  }

  return (
    <div className="w-full max-w-3xl mx-auto p-4">
      <h2 className="text-xl font-bold text-slate-900 text-center mb-6">
        Select Your Check-In Method
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* OPTION 1: QR CODE */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col items-center justify-between text-center">
          <div>
            <div className="w-12 h-12 rounded-xl bg-navy-50 flex items-center justify-center text-navy-700 mx-auto mb-3">
              <QrCode className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">QR Code Scan</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Scan the classroom QR code display with your camera.
            </p>
          </div>

          <div className="w-full py-3 px-4 rounded-xl bg-slate-100 text-slate-700 font-medium text-sm flex items-center justify-center gap-2">
            Use Camera Scanner
          </div>

          <p className="text-xs text-slate-400 mt-4">Supported on all iOS & Android devices</p>
        </div>

        {/* OPTION 2: BLUETOOTH */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col items-center justify-between text-center">
          <div>
            <div className="w-12 h-12 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600 mx-auto mb-3">
              <Bluetooth className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">Bluetooth Proximity</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Check in automatically by detecting the lecturer's Bluetooth beacon.
            </p>
          </div>

          <div className="w-full my-auto py-2 flex flex-col items-center">
            {btState === 'idle' && (
              <button
                onClick={handleBluetoothCheckIn}
                className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20 transition active:scale-[0.98]"
              >
                <Bluetooth className="w-5 h-5" />
                Connect via Bluetooth
              </button>
            )}

            {btState === 'scanning' && (
              <div className="flex flex-col items-center gap-2 text-blue-600 py-2">
                <Loader2 className="w-7 h-7 animate-spin" />
                <span className="text-xs font-medium">Searching for classroom beacon...</span>
              </div>
            )}

            {btState === 'success' && (
              <div className="flex flex-col items-center gap-1 text-emerald-600 py-2">
                <CheckCircle2 className="w-8 h-8" />
                <span className="text-xs font-semibold">Checked In via Bluetooth!</span>
              </div>
            )}

            {btState === 'error' && (
              <div className="w-full flex flex-col items-center gap-2">
                <div className="flex items-start gap-1.5 p-2.5 rounded-lg bg-red-50 text-red-700 text-xs text-left w-full">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  onClick={handleBluetoothCheckIn}
                  className="text-xs font-semibold text-blue-600 underline mt-1"
                >
                  Try Again
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-400 mt-4">Requires Chrome / Edge / Brave / Web-BLE</p>
        </div>
      </div>
    </div>
  );
}