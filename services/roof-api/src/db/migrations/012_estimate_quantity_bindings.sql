ALTER TABLE roof_ops.estimate_version DROP CONSTRAINT estimate_version_action_check;
ALTER TABLE roof_ops.estimate_version ADD CONSTRAINT estimate_version_action_check CHECK(action IN('create','update','submit','approve','reject','revise','rebase','alternative','bind_takeoff','unbind_takeoff'));
