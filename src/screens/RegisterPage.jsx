import React, { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { CheckCircle2, CreditCard, IdCard, Users } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/button';

const steps = [
  { icon: IdCard, title: 'Create account', text: 'Sign up with email or Google and fill in your college details.' },
  { icon: CreditCard, title: 'Pay once', text: 'Pay the registration fee securely via Razorpay (UPI, cards, netbanking).' },
  { icon: CheckCircle2, title: 'Choose events', text: 'Use your participant ID to choose the eligible events covered by your pass.' },
  { icon: Users, title: 'Build your team', text: 'For team events, create a team and invite members by their ID.' },
];

function RegisterPage() {
  const { user } = useAuth();
  const review = import.meta.env.VITE_TECHKRITI_REVIEW_ONLY === 'true';
  const [fee, setFee] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    if (review) return;
    supabase.from('settings').select('fee_amount, registrations_open, max_events').eq('id', 1).single()
      .then(({ data }) => { if (data) { setFee(data); setOpen(data.registrations_open); } });
  }, [review]);

  return (
    <div className="mx-auto max-w-6xl px-5 pb-10 pt-32">
      <div className="grid items-center gap-10 lg:grid-cols-2">
        <div>
          <p className="section-eyebrow">Registration</p>
          <h1 className="font-display mt-2 text-4xl font-black md:text-5xl">Get your <span className="text-gradient">Techkriti 3.0</span> pass</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            {fee ? `The general pass covers up to ${fee.max_events} eligible events.` : 'Check event eligibility and the current registration status before paying.'}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            {review ? <p role="status">Review build: registration and payments are disabled.</p> : open === true ? (
              <Button asChild variant="hero" size="lg">
                <Link to={user ? '/dashboard' : '/auth'}>{user ? 'Go to my dashboard' : 'Register now'}</Link>
              </Button>
            ) : (
              <p className="rounded-full border border-warning/50 px-4 py-2 text-warning">{open === null ? 'Registration availability is not confirmed.' : 'Registrations are currently closed.'}</p>
            )}
            {!user && <Link to="/auth" className="text-sm text-muted-foreground hover:text-foreground">Already registered? Sign in</Link>}
          </div>
        </div>
        <div className="glass glow rounded-3xl p-8 text-center">
          <p className="text-sm uppercase tracking-widest text-muted-foreground">General registration</p>
          <p className="font-display text-gradient mt-2 text-6xl font-black">₹{fee?.fee_amount ?? '—'}</p>
          <p className="mt-2 text-sm text-muted-foreground">per person · one-time · eligible events only</p>
          <ul className="mt-6 space-y-2 text-left text-sm">
            {['Unique participant ID', 'Personal schedule & venues', 'Team creation & invites', 'Certificate of participation'].map((t) => (
              <li key={t} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-success" /> {t}</li>
            ))}
          </ul>
        </div>
      </div>

      <section className="glass mt-10 rounded-2xl p-6">
        <h2 className="font-display text-xl font-bold">Event rules and prizes</h2>
        <p className="mt-2 text-sm text-muted-foreground">Check the event page for eligibility and any separate fees. Prize details appear on the event page once published.</p>
        <Link to="/events" className="mt-3 inline-block text-primary underline">Browse events</Link>
      </section>
      <div className="mt-16 grid gap-4 md:grid-cols-4">
        {steps.map((s, i) => (
          <div key={s.title} className="glass rounded-2xl p-6">
            <div className="flex items-center gap-3">
              <span className="font-display text-sm text-primary">0{i + 1}</span>
              <s.icon className="h-5 w-5 text-accent" />
            </div>
            <h3 className="mt-3 font-semibold">{s.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default RegisterPage;
