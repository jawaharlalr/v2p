import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Cart from './pages/Cart';
import Orders from './pages/Orders';

const mockPlaceOrder = jest.fn();
const mockSnapshotOrders = jest.fn();
const mockAuthValue = {
  user: { uid: 'u-1', displayName: 'Arjun Mehta', email: 'arjun@example.com' },
  isFirebaseConfigured: true,
};
const mockConfigValue = {
  storefront: {
    deliveryEnabled: false,
  },
};
const mockCartValue = {
  cartItems: [
    {
      id: 'c-1',
      fileName: 'Upper Body.stl',
      technology: 'FDM',
      material: 'PLA',
      infill: 20,
      layerHeight: 0.2,
      wallLoops: 2,
      color: { name: 'Pitch Black', hex: '#18181B' },
      totalFilamentGrams: 12.56,
      estimatedPrintTimeLabel: '49m 59s',
      requiredPlates: 1,
      quantity: 1,
      unitPrice: 89.67,
      totalPrice: 89.67,
      quotationToken: { payload: {}, signature: 'sig' },
    },
  ],
  cartLoading: false,
  cartError: '',
  cartSummary: {
    totalMaterialCost: 18.84,
    totalMachineCost: 20.83,
    totalOtherCharges: 50,
    totalAmount: 89.67,
    totalUnits: 1,
    hasMissingPricing: false,
  },
  updateItemQuantity: jest.fn(),
  removeFromCart: jest.fn(),
  placeOrder: mockPlaceOrder,
};

jest.mock('./firebase', () => ({
  db: {},
  isFirebaseConfigured: true,
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn(() => 'orders-col'),
  query: jest.fn(() => 'orders-query'),
  where: jest.fn(() => 'orders-where'),
  onSnapshot: (...args) => mockSnapshotOrders(...args),
}));

jest.mock('./context/AuthContext', () => ({
  useAuth: () => mockAuthValue,
}));

jest.mock('./context/ConfigContext', () => ({
  useConfig: () => mockConfigValue,
}));

jest.mock('./context/CartContext', () => ({
  useCart: () => mockCartValue,
}));

beforeEach(() => {
  mockPlaceOrder.mockReset();
  mockPlaceOrder.mockResolvedValue({ orderNumber: 'V2P-123456' });
  mockSnapshotOrders.mockReset();
  mockConfigValue.storefront = { deliveryEnabled: false };
});

test('Cart blocks selecting Delivery when disabled, shows Coming Soon without mentioning admin, and asks address only when Delivery is enabled and selected', async () => {
  const { rerender } = render(
    <MemoryRouter>
      <Cart />
    </MemoryRouter>
  );

  expect(screen.getByText('Print Time')).toBeInTheDocument();
  expect(screen.queryByText('Machine Cost')).not.toBeInTheDocument();
  expect(screen.getByText('₹19')).toBeInTheDocument();
  expect(screen.getByText('₹21')).toBeInTheDocument();
  expect(screen.getByText('₹50')).toBeInTheDocument();
  expect(screen.getAllByText('₹90').length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText(/₹18\.84|₹20\.83|₹89\.67/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/round/i)).not.toBeInTheDocument();

  const takeAwayBtn = screen.getByRole('radio', { name: /Take Away/i });
  const deliveryBtn = screen.getByRole('radio', { name: /Delivery/i });

  expect(takeAwayBtn).toHaveAttribute('aria-checked', 'true');
  expect(deliveryBtn).toBeDisabled();
  expect(screen.getByText('Coming Soon')).toBeInTheDocument();
  expect(screen.queryByText(/admin/i)).not.toBeInTheDocument();

  // Clicking disabled Delivery keeps Take Away active and hides address fields
  fireEvent.click(deliveryBtn);
  expect(takeAwayBtn).toHaveAttribute('aria-checked', 'true');
  expect(screen.queryByLabelText(/Street \/ Building Address/i)).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/City \*/i)).not.toBeInTheDocument();

  // Place Take Away order with name + phone only (+91 prefix added)
  expect(screen.getByText('+91')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Phone \*/i), { target: { value: '9876543210' } });
  fireEvent.click(screen.getByRole('button', { name: /Place Order/i }));

  await waitFor(() => {
    expect(mockPlaceOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        fulfillmentMethod: 'takeaway',
        shippingAddress: expect.objectContaining({
          fulfillmentMethod: 'takeaway',
          fullName: 'Arjun Mehta',
          phone: '+91 9876543210',
        }),
      })
    );
  });

  // When Admin enables Delivery, Delivery becomes selectable, Coming Soon disappears, and address inputs appear once selected
  mockConfigValue.storefront = { deliveryEnabled: true };
  rerender(
    <MemoryRouter>
      <Cart />
    </MemoryRouter>
  );

  const enabledDeliveryBtn = screen.getByRole('radio', { name: /Delivery/i });
  expect(enabledDeliveryBtn).not.toBeDisabled();
  expect(screen.queryByText('Coming Soon')).not.toBeInTheDocument();

  fireEvent.click(enabledDeliveryBtn);
  expect(enabledDeliveryBtn).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByLabelText(/Street \/ Building Address \*/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/City \*/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/State \/ PIN Code \*/i)).toBeInTheDocument();
});

test('Orders expanded view omits Orientation, Cost Breakdown, Gyroid, and Supports & Walls', async () => {
  mockSnapshotOrders.mockImplementation((_q, onData) => {
    onData({
      docs: [
        {
          id: 'ord-1',
          data: () => ({
            orderNumber: 'V2P-888111',
            status: 'Order Placed',
            fulfillmentMethod: 'takeaway',
            totalAmount: 89.67,
            otherChargesTotal: 50,
            shippingAddress: {
              fulfillmentMethod: 'takeaway',
              fullName: 'Arjun Mehta',
              street: 'Take Away (Workshop Pickup)',
              phone: '9876543210',
            },
            items: [
              {
                fileName: 'Upper Body.stl',
                technology: 'FDM',
                material: 'PLA',
                layerHeight: '0.2 mm',
                infill: 20,
                autoSupports: true,
                wallLoops: 2,
                scalePercent: 100,
                dimensions: { lengthMm: 40, widthMm: 30, heightMm: 20 },
                totalFilamentGrams: 12.56,
                estimatedPrintTimeLabel: '49m 59s',
                quantity: 1,
                unitPrice: 89.67,
                totalPrice: 89.67,
                materialCost: 18.84,
                machineCost: 20.83,
                otherChargesTotal: 50,
                selectedOrientation: { preset: 'flat', label: '+Y Down' },
                color: { name: 'Pitch Black', hex: '#18181B' },
              },
            ],
          }),
        },
      ],
    });
    return () => {};
  });

  render(
    <MemoryRouter>
      <Orders />
    </MemoryRouter>
  );

  fireEvent.click(await screen.findByRole('button', { name: /View Details/i }));

  expect(screen.getByText('0.2 mm · 20%')).toBeInTheDocument();
  expect(screen.getByText('Take Away & Contact')).toBeInTheDocument();
  expect(screen.queryByText(/\(Gyroid\)/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Supports & Walls/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Yes \(Tree\)/i)).not.toBeInTheDocument();
  expect(screen.queryByText('Orientation')).not.toBeInTheDocument();
  expect(screen.queryByText('+Y Down')).not.toBeInTheDocument();
  expect(screen.queryByText('Cost Breakdown')).not.toBeInTheDocument();
  expect(screen.queryByText(/Mat ₹/i)).not.toBeInTheDocument();
});
