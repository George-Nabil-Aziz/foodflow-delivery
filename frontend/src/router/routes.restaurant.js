const DashboardLayout = () => import('../layouts/DashboardLayout.vue');

const meta = { requiresAuth: true, roles: ['RESTAURANT'] };

export const restaurantRoutes = [
  {
    path: '/restaurant',
    component: DashboardLayout,
    children: [
      { path: '', name: 'restaurant-dashboard', meta, component: () => import('../views/restaurant/DashboardView.vue') },
      { path: 'orders', name: 'restaurant-orders', meta, component: () => import('../views/restaurant/IncomingOrdersView.vue') },
      { path: 'orders/:id', name: 'restaurant-order-detail', meta, component: () => import('../views/restaurant/OrderDetailView.vue') },
      { path: 'menu', name: 'restaurant-menu', meta, component: () => import('../views/restaurant/MenuItemsView.vue') },
      { path: 'categories', name: 'restaurant-categories', meta, component: () => import('../views/restaurant/CategoriesView.vue') },
      { path: 'categories/new', name: 'restaurant-category-new', meta, component: () => import('../views/restaurant/CategoryFormView.vue') },
      { path: 'categories/:id/edit', name: 'restaurant-category-edit', meta, props: true, component: () => import('../views/restaurant/CategoryFormView.vue') },
      { path: 'statement', name: 'restaurant-statement', meta, component: () => import('../views/restaurant/StatementView.vue') },
      { path: 'complaints', name: 'restaurant-complaints', meta, component: () => import('../views/restaurant/ComplaintsView.vue') },
      { path: 'promotions', name: 'restaurant-promotions', meta, component: () => import('../views/restaurant/PromotionsView.vue') },
      { path: 'promotions/new', name: 'restaurant-promotion-new', meta, component: () => import('../views/restaurant/PromotionFormView.vue') },
      { path: 'promotions/:id/edit', name: 'restaurant-promotion-edit', meta, props: true, component: () => import('../views/restaurant/PromotionFormView.vue') },
      { path: 'analytics', name: 'restaurant-analytics', meta, component: () => import('../views/restaurant/AnalyticsView.vue') },
      { path: 'profile', name: 'restaurant-profile', meta, component: () => import('../views/restaurant/ProfileView.vue') },
      { path: 'hours', name: 'restaurant-hours', meta, component: () => import('../views/restaurant/HoursView.vue') },
    ],
  },
];
