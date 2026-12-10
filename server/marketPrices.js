
/* Krishak Market Prices
   Uses Agmarknet mandi data through the India Mandi Prices API.
   Prices are reported in rupees per quintal.
*/

const MANDI_API_URL = "https://api.dharun.dev/v1/mandi";
const REQUEST_TIMEOUT_MS = 12000;
const MAX_LIMIT = 1000;

function normaliseRecord(raw) {
  const numericValue = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };

  return {
    commodity: raw.commodity || "",
    variety: raw.variety || "",
    grade: raw.grade || "",
    state: raw.state || "",
    district: raw.district || "",
    market: raw.market || "",
    minPrice: numericValue(raw.min_price),
    maxPrice: numericValue(raw.max_price),
    modalPrice: numericValue(raw.modal_price),
    arrivalDate: raw.date || "",
  };
}

function getLimit(value) {
  const parsed = Number.parseInt(String(value || "20"), 10);
  if (!Number.isFinite(parsed)) return 20;
  return Math.min(Math.max(parsed, 1), MAX_LIMIT);
}

export function registerMarketPriceRoutes(app) {
  app.get("/api/market-prices", async (req, res) => {
    const { commodity, state, district } = req.query;

    const params = new URLSearchParams({
      limit: String(getLimit(req.query.limit)),
    });

    if (commodity) params.set("commodity", String(commodity).trim());
    if (state) params.set("state", String(state).trim());
    if (district) params.set("district", String(district).trim());

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS
    );

    try {
      const response = await fetch(
        `${MANDI_API_URL}?${params.toString()}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        console.error("[MarketPrices] Mandi API returned HTTP", response.status);

        return res.status(502).json({
          code: "UPSTREAM_ERROR",
          message: "The mandi price provider returned an error. Please try again later.",
        });
      }

      const data = await response.json();

      if (!Array.isArray(data?.data)) {
        return res.status(502).json({
          code: "INVALID_RESPONSE",
          message: "The mandi price provider returned an invalid response.",
        });
      }

      const records = data.data.map(normaliseRecord);

      return res.json({
        records,
        total: Number.isFinite(Number(data?.meta?.total))
          ? Number(data.meta.total)
          : records.length,
        fetched_at: data?.meta?.retrieved || new Date().toISOString(),
        unit: "INR per quintal",
        source:
          data?.meta?.source?.attribution ||
          "Agmarknet mandi prices via India Mandi Prices API",
        note: data?.meta?.note || "",
      });
    } catch (error) {
      if (error?.name === "AbortError") {
        return res.status(504).json({
          code: "TIMEOUT",
          message: "Market price service timed out. Please try again.",
        });
      }

      console.error("[MarketPrices] Mandi API network error:", {
        name: error?.name,
        causeCode: error?.cause?.code,
        causeMessage: error?.cause?.message,
      });

      return res.status(502).json({
        code: "NETWORK_ERROR",
        message: "Could not reach the mandi price service. Please try again later.",
      });
    } finally {
      clearTimeout(timeout);
    }
  });
}
