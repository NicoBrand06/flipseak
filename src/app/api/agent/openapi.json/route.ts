// OpenAPI description that Muse reads to build its FlipSeak connector.

export function GET(request: Request) {
  const origin = new URL(request.url).origin;
  return Response.json({
    openapi: "3.1.0",
    info: {
      title: "FlipSeak deal finder",
      version: "1.0.0",
      description:
        "Send used-item listings you found on Facebook Marketplace. FlipSeak quick-scans each one cheaply, runs a full sold-price check only on strong candidates, and saves BUY/NEGOTIATE deals to the owner's Flip Log. FlipSeak never contacts sellers. Do NOT message, offer, buy, or share any personal information with sellers; only report results to the owner.",
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
    },
    security: [{ bearer: [] }],
    paths: {
      "/api/agent/scan": {
        post: {
          operationId: "scanListings",
          summary: "Evaluate 1-20 listings for resale profit",
          description:
            "Send listings in batches (up to 20). Each listing is checked at most once; resending returns status 'duplicate'. Results: 'checked' (with verdict BUY/NEGOTIATE/PASS, max_buy and target_offer), 'skipped' (not cheap enough on the quick scan), 'unclear', 'over_budget' (try again later or tomorrow), 'duplicate', 'error'. Tell the owner about BUY and NEGOTIATE results with the listing link.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["listings"],
                  properties: {
                    listings: {
                      type: "array",
                      minItems: 1,
                      maxItems: 20,
                      items: {
                        type: "object",
                        required: ["title", "price"],
                        properties: {
                          title: { type: "string", description: "Listing title as shown" },
                          price: { type: ["number", "null"], description: "Asking price in USD" },
                          description: { type: "string", description: "Listing description text, if any" },
                          url: { type: "string", description: "Marketplace listing link" },
                          image_url: { type: "string", description: "Direct link to the main photo, if available" },
                          location: { type: "string" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "One result per listing, plus today's spend and budget" } },
        },
      },
      "/api/agent/status": {
        get: {
          operationId: "budgetStatus",
          summary: "Today's spend, daily budget and what's left",
          responses: { "200": { description: "Budget status" } },
        },
      },
    },
  });
}
