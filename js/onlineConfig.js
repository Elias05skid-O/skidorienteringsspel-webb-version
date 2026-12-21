// Where accounts, friends and the topplista are kept: a Supabase project (https://supabase.com), set up with
// supabase/schema.sql (see supabase/README.md). Empty: no accounts, and the topplista shows only this device's
// own best times. The anon key is meant to be public: what anyone may do is decided by the rules in schema.sql.
// Fill in both, and add the url to connect-src in index.html's Content-Security-Policy.
export const ONLINE = {
  url: 'https://noktmgxjylerhhydhczo.supabase.co',
  anonKey: 'sb_publishable_qnC7N70nyGO4cL5Ixp_sgg_NnUistp9',
  /**
   * Accounts are made with a name only; the server is given an address made from the name at this domain.
   * Nothing is ever sent there (e-mail confirmation is turned off, see supabase/README.md).
   */
  emailDomain: 'spelare.example.com',
};
