-- Saving the same numeric values still confirms the merchant's actual shelf price.
drop trigger pilot_offer_observation on public.pilot_offers;
create trigger pilot_offer_observation
  before update of price_paise, in_stock on public.pilot_offers
  for each row
  execute function private.record_pilot_offer_update();
