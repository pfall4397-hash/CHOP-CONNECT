import heroMarketplaceBanner from '../assets/images/hero_marketplace_banner_1797184609837.jpg';
import productBeauteKarite from '../assets/images/karite_baobab_clean_1798238316190.jpg';
import productBoubouWax from '../assets/images/product_boubou_wax_1797184612016.jpg';
import productDecoPanier from '../assets/images/product_deco_panier_1797184612347.jpg';
import productTechEarbuds from '../assets/images/product_tech_earbuds_1797184611343.jpg';
import shopDakarMode from '../assets/images/shop_dakar_mode_1797184612149.jpg';

export const MEDIA_ASSETS = {
  heroMarketplaceBanner,
  productBeauteKarite,
  productBoubouWax,
  productDecoPanier,
  productTechEarbuds,
  shopDakarMode,
} as const;

const LEGACY_PATH_MAP: Record<string, string> = {
  '/src/assets/images/hero_marketplace_banner_1797184609837.jpg': heroMarketplaceBanner,
  '/src/assets/images/product_beaute_karite_1797184611627.jpg': productBeauteKarite,
  '/src/assets/images/karite_baobab_clean_1798238316190.jpg': productBeauteKarite,
  '/src/assets/images/product_boubou_wax_1797184612016.jpg': productBoubouWax,
  '/src/assets/images/product_deco_panier_1797184612347.jpg': productDecoPanier,
  '/src/assets/images/product_tech_earbuds_1797184611343.jpg': productTechEarbuds,
  '/src/assets/images/shop_dakar_mode_1797184612149.jpg': shopDakarMode,
};

export function resolveBundledAssetUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  return LEGACY_PATH_MAP[trimmed] || trimmed;
}
