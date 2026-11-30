// Public browser configuration. Never put a service-role or admin secret here.
window.FINDS_CONFIG = {
  supabaseUrl: 'https://cztyzngwyzjnpltapqve.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN6dHl6bmd3eXpqbnBsdGFwcXZlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5MDQ0NzMsImV4cCI6MjExMTQ4MDQ3M30.MeaGsJV75k0cwnmZ4viqGR3lf400uPrzXnaPTd6syI4',
  contactDetails: 'Instagram @finds.egypt · aly.rayan067@gmail.com',
  // Public InstaPay payment address, supplied by the Finds owner.
  instaPayDetails: 'alyrayan06@instapay',
  // Egyptian international number, digits only, starting with 20. Leave blank until known.
  findsWhatsApp: '201098658582',
  // Admin highlights only; these do not change the 48-hour expiry rule.
  adminOverdueHours: { ordered: 72, inTransit: 72 },
  styles: ['Grunge', 'Coquette', 'Streetwear', '90s Vintage', 'Old Money', 'Y2K'],
  itemTypes: ['Skirts', 'Tops', 'Blouses', 'Dresses', 'Hoodies', 'Trousers', 'T-shirts', 'Jeans', 'Shirts', 'Knitwear', 'Blazers']
};
