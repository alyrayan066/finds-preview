// Public browser configuration. Never put a service-role or admin secret here.
window.FINDS_CONFIG = {
  supabaseUrl: 'https://cztyzngwyzjnpltapqve.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN6dHl6bmd3eXpqbnBsdGFwcXZlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5MDQ0NzMsImV4cCI6MjExMTQ4MDQ3M30.MeaGsJV75k0cwnmZ4viqGR3lf400uPrzXnaPTd6syI4',
  contactDetails: 'Instagram @finds.egypt · aly.rayan067@gmail.com',
  // Public InstaPay payment address, supplied by the Finds owner.
  instaPayDetails: 'alyrayan06@instapay',
  // Optional: the owner's own payment link from the InstaPay app (Request money → share payment link),
  // which starts with https://ipn.eg/S/. When set, sellers get an "Open InstaPay" button. InstaPay has no
  // published way to pre-fill an amount, so the amount is always shown and copied separately.
  instaPayLink: '',
  // Admin highlights only; these do not change the 48-hour expiry rule.
  adminOverdueHours: { ordered: 72, inTransit: 72 },
  styles: ['Streetwear', 'Y2K', 'Retro', 'Modest', 'Old Money', 'Coquette', 'Grunge', 'Minimal', 'Sporty'],
  // Clothing sizes a seller can choose for a piece. "Not specified" is saved but never shown to buyers.
  sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One Size', 'Not specified'],
  itemTypes: ['Skirts', 'Tops', 'Blouses', 'Dresses', 'Hoodies', 'Trousers', 'T-shirts', 'Jeans', 'Shirts', 'Knitwear', 'Blazers']
};
