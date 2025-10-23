-- =====================================================
-- Enhanced Classification System Database Schema
-- Standalone implementation for safe testing
-- =====================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Projects table (simplified for standalone testing)
CREATE TABLE IF NOT EXISTS projects (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  name TEXT NOT NULL,
  organization_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Mandates table (bank accounts)
CREATE TABLE IF NOT EXISTS mandates (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  account_number TEXT,
  bank_name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Transactions table
CREATE TABLE IF NOT EXISTS transactions (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  mandate_id UUID REFERENCES mandates(id) ON DELETE CASCADE,
  
  -- Transaction details
  description TEXT NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  currency TEXT DEFAULT 'CHF',
  transaction_date DATE NOT NULL,
  counterparty TEXT,
  reference TEXT,
  
  -- Classification results
  suggested_debit_account TEXT,
  suggested_credit_account TEXT,
  account_name TEXT,
  ai_confidence INTEGER CHECK (ai_confidence >= 0 AND ai_confidence <= 100),
  ai_reasoning TEXT,
  vat_rate DECIMAL(4, 2),
  vat_code TEXT,
  
  -- Status
  status TEXT CHECK (status IN ('pending', 'classified', 'approved', 'rejected')) DEFAULT 'pending',
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Classification proposals for learning system
CREATE TABLE IF NOT EXISTS classification_proposals (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  proposal_id TEXT UNIQUE NOT NULL,
  transaction_data JSONB NOT NULL,
  proposed_classification JSONB NOT NULL,
  status TEXT CHECK (status IN ('pending', 'approved', 'modified', 'rejected')) DEFAULT 'pending',
  confidence INTEGER CHECK (confidence >= 0 AND confidence <= 100),
  user_feedback TEXT,
  final_classification JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE
);

-- Learned patterns from user corrections
CREATE TABLE IF NOT EXISTS transaction_patterns (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  counterparty TEXT NOT NULL,
  description_pattern TEXT NOT NULL,
  account TEXT NOT NULL,
  account_name TEXT,
  vat_rate DECIMAL(4,2) DEFAULT 8.1,
  confidence INTEGER DEFAULT 95,
  frequency_count INTEGER DEFAULT 1,
  last_seen TIMESTAMPTZ DEFAULT NOW(),
  learned_from TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  
  UNIQUE(project_id, counterparty, description_pattern)
);

-- Account education system
CREATE TABLE IF NOT EXISTS account_education (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  swiss_purpose TEXT NOT NULL,
  togeco_examples TEXT[] DEFAULT '{}',
  vat_implications JSONB DEFAULT '{}',
  when_to_use TEXT[] DEFAULT '{}',
  when_not_to_use TEXT[] DEFAULT '{}',
  common_mistakes TEXT[] DEFAULT '{}',
  usage_frequency INTEGER DEFAULT 0,
  last_used TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  
  UNIQUE(project_id, account_number)
);

-- Classification metrics tracking
CREATE TABLE IF NOT EXISTS classification_metrics (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  date DATE DEFAULT CURRENT_DATE,
  total_transactions INTEGER DEFAULT 0,
  auto_approved INTEGER DEFAULT 0,
  manual_review INTEGER DEFAULT 0,
  user_corrections INTEGER DEFAULT 0,
  accuracy_by_source JSONB DEFAULT '{}',
  confidence_distribution JSONB DEFAULT '{}',
  new_patterns_learned INTEGER DEFAULT 0,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  
  UNIQUE(project_id, date)
);

-- Performance optimization indexes
CREATE INDEX IF NOT EXISTS idx_transactions_project ON transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_transactions_mandate ON transactions(mandate_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_counterparty ON transactions(counterparty);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);

CREATE INDEX IF NOT EXISTS idx_proposals_status ON classification_proposals(status, project_id);
CREATE INDEX IF NOT EXISTS idx_proposals_confidence ON classification_proposals(confidence, project_id);

CREATE INDEX IF NOT EXISTS idx_patterns_counterparty ON transaction_patterns(counterparty, project_id);
CREATE INDEX IF NOT EXISTS idx_patterns_confidence ON transaction_patterns(confidence DESC, project_id);
CREATE INDEX IF NOT EXISTS idx_patterns_frequency ON transaction_patterns(frequency_count DESC, project_id);

CREATE INDEX IF NOT EXISTS idx_metrics_date ON classification_metrics(date DESC, project_id);

-- Insert Swiss Chart of Accounts education data
INSERT INTO account_education (account_number, account_name, swiss_purpose, togeco_examples, vat_implications, when_to_use, when_not_to_use, common_mistakes, project_id)
SELECT 
  '3200', 'Verkaufserlöse', 'Revenue from sales of goods and services',
  ARRAY['TWINT payments from customers', 'Stripe e-commerce transactions', 'PayPal sales revenue'],
  '{"standard_rate": 8.1, "special_cases": ["Export sales = 0% VAT"]}'::jsonb,
  ARRAY['Customer payments for products', 'Payment processor settlements'],
  ARRAY['Refunds (use liability account)', 'Internal transfers'],
  ARRAY['Classifying refunds as negative revenue', 'Missing VAT on domestic sales'],
  p.id
FROM projects p
WHERE NOT EXISTS (
  SELECT 1 FROM account_education ae WHERE ae.account_number = '3200' AND ae.project_id = p.id
);

INSERT INTO account_education (account_number, account_name, swiss_purpose, togeco_examples, vat_implications, when_to_use, when_not_to_use, common_mistakes, project_id)
SELECT 
  '5700', 'Steuern und Abgaben', 'Government taxes and social security contributions',
  ARRAY['AHV/IV/EO/ALV payments', 'VAT payments to Steuerverwaltung'],
  '{"standard_rate": 0.0, "special_cases": ["All government payments are VAT exempt"]}'::jsonb,
  ARRAY['Social security payments', 'Tax authority payments'],
  ARRAY['Private tax payments (use Privatentnahme)'],
  ARRAY['Adding VAT to government payments'],
  p.id
FROM projects p
WHERE NOT EXISTS (
  SELECT 1 FROM account_education ae WHERE ae.account_number = '5700' AND ae.project_id = p.id
);

INSERT INTO account_education (account_number, account_name, swiss_purpose, togeco_examples, vat_implications, when_to_use, when_not_to_use, common_mistakes, project_id)
SELECT 
  '6600', 'Werbeaufwand Digital', 'Digital advertising expenses',
  ARRAY['Facebook/Meta advertising', 'Google Ads campaigns', 'TikTok advertising'],
  '{"standard_rate": 8.1, "special_cases": ["International digital services may have reverse charge"]}'::jsonb,
  ARRAY['Online advertising platforms', 'Social media promotion'],
  ARRAY['Traditional print advertising (use 6610)', 'Website development (use 6700)'],
  ARRAY['Mixing with IT expenses', 'Missing reverse charge VAT'],
  p.id
FROM projects p
WHERE NOT EXISTS (
  SELECT 1 FROM account_education ae WHERE ae.account_number = '6600' AND ae.project_id = p.id
);

INSERT INTO account_education (account_number, account_name, swiss_purpose, togeco_examples, vat_implications, when_to_use, when_not_to_use, common_mistakes, project_id)
SELECT 
  '6700', 'Informatikaufwand', 'IT and software expenses',
  ARRAY['Shopify subscription', 'Adobe Creative Cloud', 'Microsoft Office 365'],
  '{"standard_rate": 8.1, "special_cases": ["International SaaS may have reverse charge VAT"]}'::jsonb,
  ARRAY['Software subscriptions', 'IT services', 'Cloud services'],
  ARRAY['Hardware purchases (use 6500)', 'Website advertising (use 6600)'],
  ARRAY['Confusing with office supplies', 'Missing reverse charge on international software'],
  p.id
FROM projects p
WHERE NOT EXISTS (
  SELECT 1 FROM account_education ae WHERE ae.account_number = '6700' AND ae.project_id = p.id
);

-- Function to update pattern frequency
CREATE OR REPLACE FUNCTION update_pattern_frequency()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE transaction_patterns
  SET frequency_count = frequency_count + 1,
      last_seen = NOW(),
      updated_at = NOW()
  WHERE counterparty ILIKE '%' || NEW.counterparty || '%'
    AND project_id = NEW.project_id;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to update pattern frequency when transactions are classified
CREATE TRIGGER update_pattern_frequency_trigger
  AFTER INSERT OR UPDATE ON transactions
  FOR EACH ROW
  WHEN (NEW.suggested_debit_account IS NOT NULL)
  EXECUTE FUNCTION update_pattern_frequency();

-- Function to calculate daily metrics
CREATE OR REPLACE FUNCTION calculate_daily_metrics(target_date DATE DEFAULT CURRENT_DATE)
RETURNS VOID AS $$
DECLARE
  project_record RECORD;
BEGIN
  FOR project_record IN SELECT id FROM projects LOOP
    INSERT INTO classification_metrics (
      date,
      project_id,
      total_transactions,
      auto_approved,
      manual_review,
      user_corrections,
      new_patterns_learned
    )
    SELECT
      target_date,
      project_record.id,
      COUNT(*) as total_transactions,
      COUNT(*) FILTER (WHERE ai_confidence >= 80) as auto_approved,
      COUNT(*) FILTER (WHERE ai_confidence < 80) as manual_review,
      (SELECT COUNT(*) FROM classification_proposals
       WHERE project_id = project_record.id
         AND DATE(confirmed_at) = target_date
         AND status = 'modified') as user_corrections,
      (SELECT COUNT(*) FROM transaction_patterns
       WHERE project_id = project_record.id
         AND DATE(created_at) = target_date) as new_patterns_learned
    FROM transactions
    WHERE project_id = project_record.id
      AND DATE(created_at) = target_date
    GROUP BY project_record.id
    
    ON CONFLICT (project_id, date) DO UPDATE SET
      total_transactions = EXCLUDED.total_transactions,
      auto_approved = EXCLUDED.auto_approved,
      manual_review = EXCLUDED.manual_review,
      user_corrections = EXCLUDED.user_corrections,
      new_patterns_learned = EXCLUDED.new_patterns_learned;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Create a demo project for testing
INSERT INTO projects (name, organization_id) 
VALUES ('Swiss Accounting AI - Demo Project', uuid_generate_v4())
ON CONFLICT DO NOTHING;

-- Create a demo mandate
INSERT INTO mandates (project_id, name, account_number, bank_name)
SELECT 
  p.id,
  'PostFinance Business Account',
  'CH93 0076 2011 6238 5295 7',
  'PostFinance AG'
FROM projects p
WHERE p.name = 'Swiss Accounting AI - Demo Project'
ON CONFLICT DO NOTHING;

COMMENT ON TABLE transactions IS 'Stores all financial transactions for classification';
COMMENT ON TABLE transaction_patterns IS 'Learned patterns from historical data and user corrections';
COMMENT ON TABLE classification_proposals IS 'Tracks classification proposals and user feedback for learning';
COMMENT ON TABLE classification_metrics IS 'Daily metrics for monitoring classification performance';

