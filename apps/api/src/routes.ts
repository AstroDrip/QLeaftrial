import { productCategoriesRouter } from "./modules/products/product-categories.routes.js";
import { Router } from "express";
import { adminProductRouter } from "./modules/admin/admin-product.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { productRouter } from "./modules/products/product.routes.js";
import { orderRouter } from "./modules/orders/order.routes.js";
import { geoRouter } from "./modules/geo/geo.routes.js";
import { storeSettingsRouter } from "./modules/admin/store-settings.routes.js";
import { securityRouter } from "./modules/security/security.routes.js";
import { sitemapRouter } from "./modules/seo/sitemap.routes.js";
import { sheetsRouter } from "./modules/sheets/sheets.routes.js";
import { invoiceRouter } from "./modules/orders/invoice.routes.js";
import { reviewRouter } from "./modules/reviews/review.routes.js";

import { notificationRouter } from "./modules/notifications/notification.routes.js";
import { requireSameOrigin } from "./middleware/same-origin.js";
import { blogRouter } from "./modules/blog/blog.routes.js";
import { productSpacesRouter } from "./modules/products/product-spaces.routes.js";

export const apiRouter = Router();
export const siteRouter = Router();

siteRouter.use(sitemapRouter);

// Admin and sign-in changes only from the QLeaves site (middleware/same-origin.ts).
apiRouter.use(requireSameOrigin);
apiRouter.use(blogRouter);
apiRouter.use(productSpacesRouter);
apiRouter.use(productCategoriesRouter);
apiRouter.use(authRouter);
apiRouter.use(adminProductRouter);
apiRouter.use(productRouter);
apiRouter.use(orderRouter);
apiRouter.use(geoRouter);
apiRouter.use(storeSettingsRouter);
apiRouter.use(securityRouter);
apiRouter.use(sheetsRouter);
apiRouter.use(notificationRouter);
apiRouter.use(invoiceRouter);
apiRouter.use(reviewRouter);
