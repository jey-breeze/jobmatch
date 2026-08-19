'use client';

import { useState } from 'react';
import { Button, Card } from '@/components/ui';
import { ContactForm } from './ContactForm';

export function AddContact() {
  const [open, setOpen] = useState(false);

  if (open) {
    return (
      <Card>
        <ContactForm onDone={() => setOpen(false)} />
      </Card>
    );
  }

  return (
    <Button size="sm" onClick={() => setOpen(true)}>
      New contact
    </Button>
  );
}
